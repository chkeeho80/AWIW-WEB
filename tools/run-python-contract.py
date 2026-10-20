"""Run one isolated unittest module and report failures AND internal skips.

No model weights, package installation, inference, GPU work or HTTP is added by
this launcher. The native group only uses a runtime explicitly chosen by owner.
"""
import argparse
import importlib
import importlib.util
import json
import os
from pathlib import Path
import sys
import traceback
import unittest


def emit(report, code):
    print("AWIW_PYTHON_CONTRACT_RESULT " + json.dumps(report, ensure_ascii=True))
    return code


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("script", type=Path)
    parser.add_argument("--requires", default="")
    parser.add_argument("--require-comfy", action="store_true")
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[1]
    script = args.script.resolve()
    if script.parent != root / "tests" or script.suffix != ".py" or not script.is_file():
        return emit({"status": "failed", "testsRun": 0, "skipped": [], "reason": "Choose a registered tests/*.py contract."}, 1)
    if args.require_comfy:
        comfy = Path(os.environ.get("AWIW_TEST_COMFY_ROOT", root / "runtimes/native/ComfyUI")).resolve()
        if not (comfy / "comfy/ldm/ace/ace_step15.py").is_file():
            return emit({"status": "unavailable", "testsRun": 0, "skipped": [],
                         "reason": "Existing ComfyUI ACE 1.5 source is unavailable. Set AWIW_TEST_COMFY_ROOT; no download was attempted."}, 2)
        sys.path.insert(0, str(comfy))
    for name in filter(None, args.requires.split(",")):
        try:
            importlib.import_module(name)
        except (ImportError, OSError) as error:
            return emit({"status": "unavailable", "testsRun": 0, "skipped": [],
                         "reason": f"Required test dependency {name} is unavailable: {error}"}, 2)
    try:
        # Contracts run in separate processes because several install fake
        # Comfy modules in sys.modules. Never share those mocks across files.
        sys.argv = [str(script)]
        spec = importlib.util.spec_from_file_location("awiw_contract_under_test", script)
        module = importlib.util.module_from_spec(spec)
        sys.modules[spec.name] = module
        spec.loader.exec_module(module)
        suite = unittest.defaultTestLoader.loadTestsFromModule(module)
        result = unittest.TextTestRunner(verbosity=2).run(suite)
    except Exception as error:
        traceback.print_exc()
        return emit({"status": "failed", "testsRun": 0, "skipped": [], "reason": str(error)}, 1)
    skipped = [{"test": str(test), "reason": reason} for test, reason in result.skipped]
    status = "failed" if not result.wasSuccessful() or not result.testsRun else "partial" if skipped else "passed"
    return emit({"status": status, "testsRun": result.testsRun, "skipped": skipped,
                 "failures": len(result.failures), "errors": len(result.errors)},
                0 if status == "passed" else 2 if status == "partial" else 1)


if __name__ == "__main__":
    raise SystemExit(main())
