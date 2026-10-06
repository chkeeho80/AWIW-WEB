"""Sampler seed validation and forwarding preserve integer precision; no GPU."""

import importlib.util
import sys
from contextlib import ExitStack
from pathlib import Path
from unittest import TestCase, main
from unittest.mock import patch

sys.dont_write_bytecode = True
PACK = Path(__file__).resolve().parents[1] / "resources/awiw-comfy-nodes"
sys.path.insert(0, str(PACK))
SPEC = importlib.util.spec_from_file_location(
    "awiw_sampler_integer_fixture", PACK / "features/SamplerStudio/__init__.py"
)
SAMPLER = importlib.util.module_from_spec(SPEC)
sys.modules[SPEC.name] = SAMPLER
SPEC.loader.exec_module(SAMPLER)


class SamplerIntegerTests(TestCase):
    def clean(self, value, minimum=0, maximum=SAMPLER.MAX_SEED):
        return SAMPLER._clean_integer(value, "seed", minimum, maximum)

    def test_integer_above_binary64_exact_range_is_preserved(self):
        seed = 2**53 + 1
        self.assertEqual(self.clean(seed), seed)

    def test_uint64_maximum_is_preserved(self):
        self.assertEqual(self.clean(2**64 - 1), 2**64 - 1)

    def test_inclusive_integer_boundaries_are_preserved(self):
        for seed in (0, 1, 2**50 + 1, 2**53 - 1, 2**64 - 2):
            with self.subTest(seed=seed):
                self.assertEqual(self.clean(seed), seed)
        self.assertEqual(self.clean(-10, -10, -1), -10)
        self.assertEqual(self.clean(10, 1, 10), 10)

    def test_integral_subclass_does_not_convert_to_float(self):
        class IntegerWithoutFloat(int):
            def __float__(self):
                raise AssertionError("Integers must not pass through float")

        seed = IntegerWithoutFloat(2**53 + 7)
        result = self.clean(seed)
        self.assertIs(type(result), int)
        self.assertEqual(result, seed)

    def test_existing_finite_integer_float_inputs_remain_supported(self):
        for value in (0.0, 1.0, 42.0, float(2**50)):
            with self.subTest(value=value):
                self.assertEqual(self.clean(value), int(value))

    def test_boolean_inputs_remain_rejected(self):
        for value in (False, True):
            with self.subTest(value=value), self.assertRaisesRegex(ValueError, "must be an integer"):
                self.clean(value)

    def test_fractional_and_nonfinite_float_inputs_remain_rejected(self):
        for value in (0.5, -0.5, float("nan"), float("inf"), float("-inf")):
            with self.subTest(value=value), self.assertRaisesRegex(ValueError, "must be an integer"):
                self.clean(value)

    def test_nonnumeric_inputs_remain_rejected(self):
        for value in (None, "42", "", [], {}, 1 + 0j):
            with self.subTest(value=value), self.assertRaisesRegex(ValueError, "must be an integer"):
                self.clean(value)

    def test_out_of_range_integers_are_rejected_without_rounding(self):
        for value in (-1, 2**64, 2**64 + 1):
            with self.subTest(value=value), self.assertRaisesRegex(ValueError, "must be between"):
                self.clean(value)
        for value in (0, 11):
            with self.subTest(value=value), self.assertRaisesRegex(ValueError, "must be between"):
                self.clean(value, 1, 10)

    def execute(self, local_seed, *, linked_seed=None):
        calls = []
        metadata = {}
        output = {"samples": object()}

        def native(model, positive, negative, latent, seed, settings, preview):
            calls.append({"seed": seed, "effective": settings, "preview": preview})
            return output

        with ExitStack() as patches:
            patches.enter_context(patch.object(SAMPLER, "_runtime_samplers", return_value=("euler",)))
            patches.enter_context(patch.object(SAMPLER, "_runtime_schedulers", return_value=("normal",)))
            patches.enter_context(patch.object(SAMPLER, "_native_ksampler", side_effect=native))
            result = SAMPLER._execute_sampler_studio(
                model=object(), positive=[], negative=[], latent_image={"samples": object()},
                seed_value=local_seed, mode="custom", preset="", steps=2, cfg=1.0,
                sampler_name="euler", scheduler="normal", denoise=1.0,
                preview_enabled=False, extra_pnginfo=metadata, unique_id="7", seed=linked_seed,
            )
        return result, calls, metadata, output

    def assert_execution_seed(self, local_seed, expected, *, linked_seed=None):
        result, calls, metadata, output = self.execute(local_seed, linked_seed=linked_seed)
        source = "local" if linked_seed is None else "linked"
        self.assertEqual(len(calls), 1)
        self.assertEqual(calls[0]["seed"], expected)
        self.assertEqual(calls[0]["effective"]["seed"], expected)
        self.assertEqual(result["ui"]["sampler_studio_seed"], [expected])
        self.assertEqual(result["ui"]["sampler_studio_seed_source"], [source])
        self.assertIs(result["result"][0], output)
        recorded = metadata[SAMPLER.RUNTIME_METADATA_KEY]["nodes"]["7"]
        self.assertEqual(recorded["seed"], expected)
        self.assertEqual(recorded["seed_source"], source)

    def test_local_execution_forwards_exact_seed_to_sampling_and_saved_metadata(self):
        for seed in (2**53 + 1, SAMPLER.MAX_SEED):
            with self.subTest(seed=seed):
                self.assert_execution_seed(seed, seed)

    def test_linked_execution_forwards_exact_seed_and_preserves_linked_source(self):
        for seed in (2**53 + 1, SAMPLER.MAX_SEED):
            with self.subTest(seed=seed):
                self.assert_execution_seed(2**53 + 3, seed, linked_seed=seed)

    def test_invalid_execution_seed_fails_before_sampling(self):
        with patch.object(SAMPLER, "_native_ksampler") as native:
            for local, linked in ((-1, None), (2**64, None), (0, -1), (0, 2**64)):
                with self.subTest(local=local, linked=linked), self.assertRaises(ValueError):
                    SAMPLER._execute_sampler_studio(
                        object(), [], [], {}, local, "custom", "", 2, 1.0,
                        "euler", "normal", 1.0, False, seed=linked,
                    )
            native.assert_not_called()

    def test_schema_validation_accepts_exact_uint64_integer_seeds(self):
        for seed in (2**53 + 1, SAMPLER.MAX_SEED):
            with self.subTest(seed=seed):
                self.assertIs(SAMPLER._validate_sampler_inputs(seed_value=seed, seed=seed), True)


if __name__ == "__main__":
    main()
