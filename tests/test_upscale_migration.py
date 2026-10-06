"""Exercise saved workflows and named API prompts without a Comfy/GPU runtime."""
from copy import deepcopy
import json
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).parents[1] / "resources/awiw-comfy-nodes"))
from _awiw_core.node_migrations import migrate_prompt_request, migrate_workflow_graph, migrate_workflow_graph_in_place
from _awiw_core.upscale_migration import RESELECT_VALUE

NODE = "Anythingwhatiwant_UpscaleStudio"
OLD = ["auto", "seedvr2.safetensors", "ema_vae.safetensors", "external.gguf", "external_vae.safetensors",
       "custom", 3.25, 3072, 1, 1.1, "euler", "simple", "wavelet", 512, 64,
       "cuda:0", "cpu", True, 32, "sageattn_2", 18446744073709551615]
EXPECTED = ["seedvr2.safetensors", "ema_vae.safetensors", "custom", 3.25, 3072,
            1, 1.1, "euler", "simple", "wavelet", 512, 64, 18446744073709551615]


def graph(backend="auto", alias=False):
    values = deepcopy(OLD)
    values[0] = backend
    return {"nodes": [{"id": 7, "type": NODE + "V3Preview" if alias else NODE,
        "widgets_values": values, "properties": {"user_note": "keep"},
        "inputs": [{"name": "image", "link": 44}, {"name": "seed", "link": 45}]}],
        "links": [[44, 1, 0, 7, 0, "IMAGE"], [45, 2, 0, 7, 1, "INT"]]}


class UpscaleMigration(unittest.TestCase):
    def test_core_choices_preserve_order_seed_connections_and_source(self):
        for backend in ("auto", "core"):
            for alias in (False, True):
                original = graph(backend, alias)
                before = deepcopy(original)
                result = migrate_workflow_graph(original)
                self.assertEqual(original, before)
                self.assertEqual(result["nodes"][0]["type"], NODE)
                self.assertEqual(result["nodes"][0]["widgets_values"], EXPECTED)
                self.assertEqual(result["links"], before["links"])
                self.assertEqual(result, migrate_workflow_graph(result))

    def test_external_requires_reselection_and_keeps_reference(self):
        result = migrate_workflow_graph(graph("external"))
        node = result["nodes"][0]
        self.assertEqual(node["widgets_values"][:2], [RESELECT_VALUE] * 2)
        self.assertEqual(node["widgets_values"][2:], EXPECTED[2:])
        self.assertTrue(node["properties"]["awiw_upscale_studio_reselect_required"])
        self.assertEqual(node["properties"]["awiw_upscale_studio_legacy_external_settings"]["external_model"], "external.gguf")
        self.assertEqual(result, migrate_workflow_graph(result))

    def test_unknown_layout_rolls_back_all_changes(self):
        original = graph(alias=True)
        original["nodes"][0]["widgets_values"].pop()
        before = deepcopy(original)
        with self.assertRaisesRegex(ValueError, "widget order"):
            migrate_workflow_graph_in_place(original)
        self.assertEqual(original, before)

    def test_nested_saved_graphs_are_migrated(self):
        source = {"nodes": [{"id": 10, "subgraph": graph()}], "definitions": {"subgraphs": [graph("external", True)]}}
        result = migrate_workflow_graph(source)
        self.assertEqual(result["nodes"][0]["subgraph"]["nodes"][0]["widgets_values"], EXPECTED)
        self.assertEqual(result["definitions"]["subgraphs"][0]["nodes"][0]["widgets_values"][0], RESELECT_VALUE)

    def test_removed_connected_socket_aborts(self):
        original = graph()
        original["nodes"][0]["inputs"].insert(1, {"name": "backend", "link": 55})
        with self.assertRaisesRegex(ValueError, "connected"):
            migrate_workflow_graph(original)

    def test_graph_edges_cannot_disagree_with_removed_socket_link(self):
        for object_map in (False, True):
            original = graph()
            original["nodes"][0]["inputs"].insert(0, {"name": "backend", "link": None})
            original["links"] = {"55": {"target_id": 7, "target_slot": 0}} if object_map else [[55, 2, 0, 7, 0, "STRING"]]
            with self.assertRaisesRegex(ValueError, "connected"):
                migrate_workflow_graph(original)

    def test_object_map_edges_follow_remaining_sockets(self):
        original = graph()
        original["nodes"][0]["inputs"].insert(0, {"name": "backend", "link": None})
        original["links"] = {"44": {"target_id": 7, "target_slot": 1}, "45": {"target_id": 7, "target_slot": 2}}
        result = migrate_workflow_graph(original)
        self.assertEqual([link["target_slot"] for link in result["links"].values()], [0, 1])

    def test_invalid_embedded_layout_cannot_fall_back_to_valid_prompt(self):
        saved = graph("external")
        saved["nodes"][0]["widgets_values"].pop()
        prompt = {"prompt": {"7": {"class_type": NODE, "inputs": {"core_model": EXPECTED[0], "core_vae": EXPECTED[1]}}},
            "extra_data": {"extra_pnginfo": {"workflow": saved}}}
        with self.assertRaisesRegex(ValueError, "widget order"):
            migrate_prompt_request(prompt)

    def test_null_backend_in_legacy_saved_layout_is_unknown(self):
        with self.assertRaisesRegex(ValueError, "unknown legacy backend"):
            migrate_workflow_graph(graph(None))

    def test_unlinked_obsolete_sockets_do_not_shift_link_endpoints(self):
        original = graph()
        original["nodes"][0]["inputs"].insert(0, {"name": "external_device", "link": None})
        for link in original["links"]:
            link[4] += 1
        result = migrate_workflow_graph(original)
        self.assertEqual(result["links"], graph()["links"])

    def test_named_prompt_removes_obsolete_controls_and_preserves_links(self):
        for backend in ("auto", "core", "external"):
            original = {"prompt": {"7": {"class_type": NODE + "V3Preview", "inputs": {
                "backend": backend, "core_model": "seedvr2.safetensors", "core_vae": "ema_vae.safetensors",
                "external_model": "other.safetensors", "cache_model": True, "seed": ["2", 0], "image": ["1", 0]}}}}
            before = deepcopy(original)
            result = migrate_prompt_request(original)
            inputs = result["prompt"]["7"]["inputs"]
            self.assertEqual(original, before)
            self.assertNotIn("backend", inputs)
            self.assertNotIn("external_model", inputs)
            self.assertEqual(inputs["seed"], ["2", 0])
            self.assertEqual(inputs["core_model"], RESELECT_VALUE if backend == "external" else "seedvr2.safetensors")
            self.assertEqual(result, migrate_prompt_request(result))

    def test_embedded_reselection_marker_blocks_normalized_default_models(self):
        saved = graph()
        saved["nodes"][0]["widgets_values"] = deepcopy(EXPECTED)
        saved["nodes"][0]["properties"]["awiw_upscale_studio_reselect_required"] = True
        original = {"prompt": {"7": {"class_type": NODE, "inputs": {"core_model": EXPECTED[0], "core_vae": EXPECTED[1]}}},
            "extra_data": {"extra_pnginfo": {"workflow": saved}}}
        result = migrate_prompt_request(original)
        self.assertEqual(result["prompt"]["7"]["inputs"]["core_model"], RESELECT_VALUE)

    def test_embedded_sentinel_without_marker_still_blocks_prompt(self):
        saved = graph()
        saved["nodes"][0]["widgets_values"] = [RESELECT_VALUE, *EXPECTED[1:]]
        prompt = {"prompt": {"7": {"class_type": NODE, "inputs": {"core_model": EXPECTED[0], "core_vae": EXPECTED[1]}}},
            "extra_data": {"extra_pnginfo": {"workflow": saved}}}
        self.assertEqual(migrate_prompt_request(prompt)["prompt"]["7"]["inputs"]["core_model"], RESELECT_VALUE)


if __name__ == "__main__":
    if len(sys.argv) > 1 and sys.argv[1] == "--graph":
        print(json.dumps(migrate_workflow_graph(json.load(sys.stdin))))
    else:
        unittest.main()
