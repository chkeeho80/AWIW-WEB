"""Real CPU arrays + fake speech weights/runtime; no model download or GPU work."""

import asyncio
import importlib.util
import json
import os
import sys
import tempfile
import threading
import time
from pathlib import Path
from types import SimpleNamespace
from unittest import TestCase, main, skipUnless
from unittest.mock import Mock, patch

sys.dont_write_bytecode = True
PACK = Path(__file__).resolve().parents[1] / "resources/awiw-radio-nodes"
spec = importlib.util.spec_from_file_location("radio_test_pack", PACK / "__init__.py", submodule_search_locations=[str(PACK)])
package = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = package
spec.loader.exec_module(package)
from radio_test_pack import contract, speech_node, mix_node, worker

HAS_AUDIO = all(importlib.util.find_spec(name) for name in ("numpy", "torch", "torchaudio"))


def script():
    return {"cast":[{"id":"narrator","name":"Narrator","speaker":"sohee","instruct":"Warm."},{"id":"visitor","name":"Visitor","speaker":"aiden","instruct":"A little surprised."}],"lines":[{"id":"one","castId":"narrator","text":"기차역은 조용했다.","pause":0.25},{"id":"two","castId":"visitor","text":"Is anyone here?","pause":0.5}]}


def weights(path):
    header=json.dumps({"weight":{"dtype":"F32","shape":[1],"data_offsets":[0,4]}}).encode()
    header+=b" "*((-len(header))%8)
    path.parent.mkdir(parents=True,exist_ok=True)
    path.write_bytes(len(header).to_bytes(8,"little")+header+b"\x00"*4)


def model(path):
    for name in contract.REQUIRED_JSON:
        file=path/name;file.parent.mkdir(parents=True,exist_ok=True)
        file.write_text(json.dumps({"model_type":"qwen3_tts","tts_model_type":"custom_voice","tts_model_size":"1b7","tokenizer_type":"qwen3_tts_tokenizer_12hz"} if name=="config.json" else {}),encoding="utf-8")
    (path/"merges.txt").write_text("#version: 0.2\na b\n",encoding="utf-8")
    for name in contract.REQUIRED_WEIGHTS:weights(path/name)
    return path


def runtime(root):
    venv=root/".awiw-radio/venv";python=venv/"Scripts/python.exe";python.parent.mkdir(parents=True)
    python.write_bytes(b"test-executable")
    (venv/"pyvenv.cfg").write_text("include-system-site-packages = true\n")
    site=venv/"Lib/site-packages"
    inherited=root/"venv/Lib/site-packages"
    (inherited/"torch").mkdir(parents=True);(inherited/"torchaudio").mkdir()
    site.mkdir(parents=True)
    (site/"awiw_comfy_runtime.pth").write_text(str(inherited))
    for name,version in contract.RUNTIME_VERSIONS.items():
        (site/name).mkdir(parents=True)
        metadata=site/f"{name}-{version}.dist-info/METADATA";metadata.parent.mkdir();metadata.write_text(f"Name: {name}\nVersion: {version}\n")
    return python


def folders(root,extras=()):return SimpleNamespace(base_path=str(root),models_dir=str(root/"models"),get_folder_paths=lambda name:list(extras))


class WorkerCleanupTests(TestCase):
    def test_temporary_share_lock_cleanup_preserves_original_progress_error(self):
        error = PermissionError("The worker stderr file is share-locked.")
        error.winerror = 32
        temporary = SimpleNamespace(name="owned-worker-directory", cleanup=Mock(side_effect=[error, None]))
        with patch.object(speech_node.tempfile, "TemporaryDirectory", return_value=temporary) as create, patch.object(speech_node.time, "sleep") as sleep:
            with self.assertRaisesRegex(ValueError, "original invalid progress"):
                with speech_node._worker_directory("owned-jobs") as directory:
                    self.assertEqual(directory, temporary.name)
                    raise ValueError("original invalid progress")
        create.assert_called_once_with(prefix="awiw-radio-", dir="owned-jobs")
        self.assertEqual(temporary.cleanup.call_count, 2)
        sleep.assert_called_once_with(0.05)

    def test_other_permission_errors_are_not_retried(self):
        for winerror in [None, 5]:
            error = PermissionError("Access denied.")
            if winerror is not None:
                error.winerror = winerror
            temporary = SimpleNamespace(name="owned-worker-directory", cleanup=Mock(side_effect=error))
            with patch.object(speech_node.tempfile, "TemporaryDirectory", return_value=temporary), patch.object(speech_node.time, "sleep") as sleep:
                with self.assertRaises(PermissionError) as raised:
                    with speech_node._worker_directory():
                        pass
            self.assertIs(raised.exception, error)
            temporary.cleanup.assert_called_once_with()
            sleep.assert_not_called()

    def test_persistent_share_lock_fails_after_bounded_retries(self):
        error = PermissionError("The worker stderr file remains share-locked.")
        error.winerror = 32
        temporary = SimpleNamespace(name="owned-worker-directory", cleanup=Mock(side_effect=error))
        with patch.object(speech_node.tempfile, "TemporaryDirectory", return_value=temporary), patch.object(speech_node.time, "sleep") as sleep:
            with self.assertRaises(PermissionError) as raised:
                with speech_node._worker_directory():
                    pass
        self.assertIs(raised.exception, error)
        self.assertEqual(temporary.cleanup.call_count, 21)
        self.assertEqual(sleep.call_count, 20)
        self.assertLessEqual(sum(call.args[0] for call in sleep.call_args_list), 1.01)


class ContractTests(TestCase):
    def test_pack_import_never_imports_qwen_tts(self):
        self.assertNotIn("qwen_tts",sys.modules)
        self.assertNotIn("transformers",sys.modules)

    def test_inputs_are_validated_before_runtime_or_model_loading(self):
        value=contract.validate_script(json.dumps(script(),ensure_ascii=False),"Korean",2**63-1)
        self.assertEqual(value,script())
        cases=[]
        def add(change):
            value=script();change(value);cases.append(value)
        add(lambda v:v["cast"][0].update(id="bad/id"));add(lambda v:v["cast"][1].update(id="narrator"))
        add(lambda v:v["cast"][0].update(speaker="clone"));add(lambda v:v["cast"][0].update(instruct="x"*501))
        add(lambda v:v["lines"][0].update(castId="unknown"));add(lambda v:v["lines"][1].update(id="one"))
        add(lambda v:v["lines"][0].update(text=" "));add(lambda v:v["lines"][0].update(text="x"*1001))
        for pause in [-1,6,float("nan"),True,"0.5"]:add(lambda v,pause=pause:v["lines"][0].update(pause=pause))
        add(lambda v:v.update(lines=[{"id":f"line-{i}","castId":"narrator","text":"x"*1000,"pause":0}for i in range(13)]))
        add(lambda v:v.update(lines=[{"id":f"line-{i}","castId":"narrator","text":"x","pause":0}for i in range(61)]))
        for value in cases:
            with self.subTest(value=value),self.assertRaises(ValueError):contract.validate_script(json.dumps(value),"Korean",0)
        for language,seed in [("Auto",0),("Korean",True),("English",-1),("Korean",2**63)]:
            with self.assertRaises(ValueError):contract.validate_script(json.dumps(script()),language,seed)

    def test_optional_notes_delivery_and_roles_preserve_legacy_shapes_and_validate_bounds(self):
        legacy=contract.validate_script(json.dumps(script(),ensure_ascii=False),"Korean",0)
        self.assertEqual(legacy,script())
        self.assertNotIn("role",legacy["cast"][0]);self.assertNotIn("note",legacy["lines"][0]);self.assertNotIn("instruct",legacy["lines"][0])
        value=script();value["cast"][0]["role"]="narrator";value["cast"][1]["role"]="character"
        value["lines"][0].update(note="  봉투를 집어 든다.  ",instruct="  Brief and curious.  ")
        value["lines"][1].update(note="",instruct="")
        validated=contract.validate_script(json.dumps(value,ensure_ascii=False),"Korean",0)
        self.assertEqual(validated["cast"][0]["role"],"narrator");self.assertEqual(validated["lines"][0]["note"],"봉투를 집어 든다.")
        self.assertEqual(validated["lines"][0]["instruct"],"Brief and curious.");self.assertEqual(validated["lines"][0]["text"],value["lines"][0]["text"])
        self.assertEqual(validated["lines"][1]["note"],"");self.assertEqual(validated["lines"][1]["instruct"],"")
        for role in [None,True,0,{},[],"","voiceover"]:
            invalid=script();invalid["cast"][0]["role"]=role
            with self.subTest(role=role),self.assertRaises(ValueError):contract.validate_script(json.dumps(invalid),"Korean",0)
        for key,maximum in [("note",500),("instruct",250)]:
            boundary=script();boundary["lines"][0][key]="x"*maximum
            self.assertEqual(len(contract.validate_script(json.dumps(boundary),"Korean",0)["lines"][0][key]),maximum)
            for content in [None,True,0,{},[],"\0","\x01","x"*(maximum+1)]:
                invalid=script();invalid["lines"][0][key]=content
                with self.subTest(key=key,content=content),self.assertRaises(ValueError):contract.validate_script(json.dumps(invalid),"Korean",0)

    def test_runtime_is_separate_and_missing_or_unpinned_dependencies_hide_models(self):
        with tempfile.TemporaryDirectory()as temp:
            root=Path(temp);model(root/"models/tts"/contract.MODEL_NAME)
            self.assertEqual(contract.installed_models(folders(root)),{})
            python=runtime(root);self.assertEqual(contract.runtime_python(root),python)
            self.assertEqual(list(contract.installed_models(folders(root))),[contract.MODEL_NAME])
            metadata=python.parent.parent/"Lib/site-packages/transformers-4.57.3.dist-info/METADATA";metadata.unlink()
            self.assertEqual(contract.installed_models(folders(root)),{})

    def test_catalog_rejects_partial_lfs_wrong_architecture_and_ambiguous_models(self):
        with tempfile.TemporaryDirectory()as temp:
            root=Path(temp);runtime(root);good=model(root/"models/tts/nested"/contract.MODEL_NAME)
            truncated=model(root/"models/tts/truncated");path=truncated/"model.safetensors";path.write_bytes(path.read_bytes()[:-1])
            pointer=model(root/"models/tts/pointer");(pointer/"speech_tokenizer/model.safetensors").write_text("version https://git-lfs.github.com/spec/v1\n")
            wrong=model(root/"models/tts/wrong");config=json.loads((wrong/"config.json").read_text());config["tts_model_size"]="0b6";(wrong/"config.json").write_text(json.dumps(config))
            incomplete=model(root/"models/tts/incomplete");(incomplete/"speech_tokenizer/configuration.json").unlink()
            self.assertEqual(contract.installed_models(folders(root)),{f"nested/{contract.MODEL_NAME}":good})
            model(root/"external/nested"/contract.MODEL_NAME)
            self.assertEqual(contract.installed_models(folders(root,[str(root/"external")])),{})

    def test_resolution_does_not_accept_arbitrary_paths(self):
        with tempfile.TemporaryDirectory()as temp:
            root=Path(temp);runtime(root);path=model(root/"models/tts/nested"/contract.MODEL_NAME);fp=folders(root)
            self.assertEqual(contract.resolve_model(f"nested/{contract.MODEL_NAME}",fp),path)
            for name in ["../other","C:/outside","/outside","nested\\model","nested//model","nested/./model",contract.SETUP_PLACEHOLDER]:
                with self.assertRaises(ValueError):contract.resolve_model(name,fp)

    def test_native_extension_remains_optional_and_exposes_exact_schema(self):
        class Node:pass
        class Extension:pass
        class Input:
            def __init__(self,name,**kwargs):self.name=name;self.kwargs=kwargs
        class Output:pass
        field=SimpleNamespace(Input=Input,Output=Output)
        io=SimpleNamespace(ComfyNode=Node,Combo=field,String=field,Int=field,Audio=field,Float=field,Boolean=field,Schema=lambda **kwargs:SimpleNamespace(**kwargs),NodeOutput=lambda *values:values)
        api=SimpleNamespace(io=io,ComfyExtension=Extension)
        with tempfile.TemporaryDirectory()as temp,patch.dict(sys.modules,{"comfy_api.latest":api,"folder_paths":folders(Path(temp))}):
            package._extension=None;extension=asyncio.run(package.comfy_entrypoint());nodes=asyncio.run(extension.get_node_list())
            schemas=[node.define_schema()for node in nodes]
            self.assertEqual([schema.node_id for schema in schemas],["AWIWRadioSpeech","AWIWRadioMix"])
            self.assertEqual([item.name for item in schemas[0].inputs],["model","language","script_json","seed"])
            self.assertEqual(schemas[0].inputs[0].kwargs["options"],[contract.SETUP_PLACEHOLDER])
            self.assertEqual([item.name for item in schemas[1].inputs],["audio","background","volume_db","loop"])
            self.assertNotIn("qwen_tts",sys.modules)


FAKE_WORKER='''import argparse,json,os,sys,time
from pathlib import Path
parser=argparse.ArgumentParser();parser.add_argument('--request');parser.add_argument('--output');args=parser.parse_args()
payload=json.loads(Path(args.request).read_text(encoding='utf-8'))
if payload.get('pid_file'):Path(payload['pid_file']).write_text(str(os.getpid()))
if payload.get('stall'):time.sleep(120)
import numpy as np
assert os.environ['HF_HUB_OFFLINE']=='1' and os.environ['TRANSFORMERS_OFFLINE']=='1'
print(json.dumps({'event':'loading','completed':0}),flush=True)
sys.stderr.write('large diagnostic\\n'*100000);sys.stderr.flush()
if payload.get('fail'):raise SystemExit(2)
if payload.get('malformed'):print('not json',flush=True);time.sleep(120)
else:
 np.save(args.output,np.full((8,),.2,dtype=np.float32),allow_pickle=False)
 print(json.dumps({'event':'line','completed':1}),flush=True)
 print(json.dumps({'event':'complete','sample_rate':payload.get('rate',24000),'samples':8}),flush=True)
'''


@skipUnless(HAS_AUDIO,"CPU audio dependencies are unavailable; use AWIW_TEST_COMFY_PYTHON")
class AudioTests(TestCase):
    def test_native_execution_validates_before_cache_release_and_returns_standard_audio(self):
        import numpy as np
        import torch
        class Node:pass
        class Bar:
            def __init__(self,total):self.total=total
            def update_absolute(self,value):order.append(f"progress:{value}")
        io=SimpleNamespace(ComfyNode=Node,NodeOutput=lambda *values:values)
        management=SimpleNamespace(throw_exception_if_processing_interrupted=lambda:order.append("interrupt"),unload_all_models=lambda:order.append("unload"),soft_empty_cache=lambda:order.append("cache"))
        def run(*args,**kwargs):
            order.append("worker");kwargs["progress"]({"event":"line","completed":2});return np.full(8,.2,dtype=np.float32),24000
        with tempfile.TemporaryDirectory()as temp:
            root=Path(temp);runtime(root);model(root/"models/tts"/contract.MODEL_NAME);order=[]
            modules={"folder_paths":folders(root),"comfy":SimpleNamespace(model_management=management),"comfy.utils":SimpleNamespace(ProgressBar=Bar)}
            with patch.dict(sys.modules,modules),patch.object(speech_node,"run_worker",side_effect=run),patch.object(torch.cuda,"is_available",return_value=True):
                node=speech_node.create_speech_node(io)
                with self.assertRaises(ValueError):node.execute(contract.MODEL_NAME,"Korean",'{"cast":[],"lines":[]}',0)
                self.assertEqual(order,[])
                output=node.execute(contract.MODEL_NAME,"Korean",json.dumps(script()),1)[0]
                self.assertEqual(order,["interrupt","unload","cache","worker","progress:2"])
                self.assertEqual(output["waveform"].shape,(1,1,8));self.assertEqual(output["sample_rate"],24000)
            order=[]
            with patch.dict(sys.modules,modules),patch.object(speech_node,"run_worker",side_effect=run),patch.object(torch.cuda,"is_available",return_value=False):node.execute(contract.MODEL_NAME,"English",json.dumps(script()),1)
            self.assertEqual(order,["worker","progress:2"])

    def test_worker_loads_once_generates_each_role_and_pause_and_repeats_seed(self):
        import numpy as np
        import torch
        with tempfile.TemporaryDirectory()as temp:
            path=model(Path(temp)/"model");events=[];loads=[];calls=[]
            class Factory:
                @classmethod
                def from_pretrained(cls,path,**kwargs):loads.append((path,kwargs));return cls()
                def generate_custom_voice(self,**kwargs):calls.append(kwargs);return [np.random.uniform(-.1,.1,2400).astype(np.float32)],24000
            payload={"model_path":str(path),"script":script(),"language":"Korean","seed":123}
            output=Path(temp)/"output.npy"
            with patch.object(torch.cuda,"is_available",return_value=False):worker.synthesize(payload,output,events.append,tts_factory=Factory)
            first=np.load(output,allow_pickle=False)
            self.assertEqual(first.size,4800+round(.75*24000));self.assertEqual(len(loads),1);self.assertEqual(len(calls),2)
            self.assertEqual([call["speaker"]for call in calls],["sohee","aiden"]);self.assertEqual([call["instruct"]for call in calls],["Warm.","A little surprised."])
            self.assertEqual(loads[0][1],{"local_files_only":True,"device_map":"cpu","dtype":torch.bfloat16,"attn_implementation":"sdpa"})
            self.assertEqual([event["event"]for event in events],["loading","line","line","complete"])
            with patch.object(torch.cuda,"is_available",return_value=False):worker.synthesize(payload,output,lambda event:None,tts_factory=Factory)
            np.testing.assert_array_equal(first,np.load(output,allow_pickle=False))

    def test_worker_speaks_only_line_text_and_combines_cast_and_line_delivery(self):
        import numpy as np
        import torch
        with tempfile.TemporaryDirectory()as temp:
            path=model(Path(temp)/"model");calls=[]
            class Factory:
                @classmethod
                def from_pretrained(cls,*args,**kwargs):return cls()
                def generate_custom_voice(self,**kwargs):calls.append(kwargs);return [np.zeros(2400,dtype=np.float32)],24000
            value=script();value["cast"][0].update(role="narrator",instruct="c"*500)
            value["cast"][1].update(role="character",instruct="")
            value["lines"][0].update(note="DO NOT VOICE: the narrator picks up an envelope.",instruct="i"*250)
            value["lines"][1].update(text="민지가 봉투를 집어 들었다고요? 제가요?",note="DO NOT VOICE: the traveller is startled.",instruct="Surprised, with a brief hesitation.")
            payload={"model_path":str(path),"script":value,"language":"Korean","seed":123}
            with patch.object(torch.cuda,"is_available",return_value=False):worker.synthesize(payload,Path(temp)/"output.npy",lambda event:None,tts_factory=Factory)
            self.assertEqual([call["text"]for call in calls],[line["text"]for line in value["lines"]])
            self.assertEqual([call["speaker"]for call in calls],["sohee","aiden"])
            self.assertEqual(calls[0]["instruct"],"c"*500+"\n"+"i"*250);self.assertEqual(len(calls[0]["instruct"]),751)
            self.assertEqual(calls[1]["instruct"],value["lines"][1]["instruct"])
            for call in calls:
                self.assertNotIn("DO NOT VOICE",call["text"]);self.assertNotIn("DO NOT VOICE",call["instruct"])
                self.assertEqual(set(call),{"text","speaker","language","instruct","non_streaming_mode","max_new_tokens"})

    def test_worker_rejects_invalid_or_over_limit_output_instead_of_saving_partial_audio(self):
        import numpy as np
        import torch
        with tempfile.TemporaryDirectory()as temp:
            path=model(Path(temp)/"model");payload={"model_path":str(path),"script":script(),"language":"English","seed":0}
            for waveform,rate in [(np.full(10,np.nan),24000),(np.zeros((2,10)),24000),(np.zeros(10),44100),(np.zeros(600*24000,dtype=np.float32),24000)]:
                class Factory:
                    @classmethod
                    def from_pretrained(cls,*args,**kwargs):return cls()
                    def generate_custom_voice(self,**kwargs):return [waveform],rate
                output=Path(temp)/"audio.npy"
                with patch.object(torch.cuda,"is_available",return_value=False),self.assertRaises(ValueError):worker.synthesize(payload,output,lambda event:None,tts_factory=Factory)
                self.assertFalse(output.exists())

    def test_parent_reads_json_progress_accepts_mono_output_and_cleans_unique_temp_files(self):
        import numpy as np
        with tempfile.TemporaryDirectory()as temp:
            root=Path(temp);fake=root/"fake.py";fake.write_text(FAKE_WORKER);jobs=root/"jobs";jobs.mkdir();events=[];interruptions=[]
            samples,rate=speech_node.run_worker(sys.executable,fake,{},interrupt=lambda:interruptions.append(1),progress=events.append,temp_root=jobs)
            self.assertEqual(rate,24000);np.testing.assert_array_equal(samples,np.full(8,.2,dtype=np.float32));self.assertGreater(len(interruptions),1)
            self.assertEqual([event["event"]for event in events],["loading","line"]);self.assertEqual(list(jobs.iterdir()),[])

    def test_cancel_terminates_only_the_owned_child_and_removes_its_job_files(self):
        class Interrupted(BaseException):pass
        with tempfile.TemporaryDirectory()as temp:
            root=Path(temp);fake=root/"fake.py";fake.write_text(FAKE_WORKER);jobs=root/"jobs";jobs.mkdir();pidfile=root/"pid"
            created=[];real=speech_node.subprocess.Popen
            def spawn(*args,**kwargs):process=real(*args,**kwargs);created.append(process);return process
            def interrupt():
                if pidfile.exists():raise Interrupted()
            with patch.object(speech_node.subprocess,"Popen",side_effect=spawn),self.assertRaises(Interrupted):speech_node.run_worker(sys.executable,fake,{"stall":True,"pid_file":str(pidfile)},interrupt=interrupt,temp_root=jobs)
            self.assertEqual(len(created),1);self.assertIsNotNone(created[0].poll());self.assertEqual(list(jobs.iterdir()),[])

    def test_worker_failure_bad_rate_and_malformed_stdout_all_clean_up(self):
        with tempfile.TemporaryDirectory()as temp:
            root=Path(temp);fake=root/"fake.py";fake.write_text(FAKE_WORKER);jobs=root/"jobs";jobs.mkdir()
            for payload in [{"fail":True},{"rate":44100},{"malformed":True}]:
                with self.assertRaises((RuntimeError,ValueError)):speech_node.run_worker(sys.executable,fake,payload,interrupt=lambda:None,temp_root=jobs)
                self.assertEqual(list(jobs.iterdir()),[])

    def test_overlapping_workers_use_separate_files(self):
        with tempfile.TemporaryDirectory()as temp:
            root=Path(temp);fake=root/"fake.py";fake.write_text(FAKE_WORKER);jobs=root/"jobs";jobs.mkdir();outputs=[];errors=[]
            def run():
                try:outputs.append(speech_node.run_worker(sys.executable,fake,{},interrupt=lambda:None,temp_root=jobs))
                except BaseException as error:errors.append(error)
            threads=[threading.Thread(target=run)for i in range(2)]
            for thread in threads:thread.start()
            for thread in threads:thread.join(timeout=15)
            self.assertFalse(errors);self.assertEqual(len(outputs),2);self.assertEqual(list(jobs.iterdir()),[])

    def test_mix_loops_or_pads_without_changing_speech_duration_channels_or_inputs(self):
        import torch
        speech=torch.tensor([[[.2,.1,-.1,-.2,.2,.1,-.1,-.2]]]);bed=torch.tensor([[[.2,-.2],[.4,-.4]]]);before=speech.clone()
        audio={"waveform":speech,"sample_rate":24000};background={"waveform":bed,"sample_rate":24000}
        looped=mix_node.mix_audio(audio,background,-20,True);padded=mix_node.mix_audio(audio,background,-20,False)
        torch.testing.assert_close(looped["waveform"],speech+torch.tensor([[[.03,-.03]*4]]));torch.testing.assert_close(padded["waveform"],speech+torch.tensor([[[.03,-.03,0,0,0,0,0,0]]]))
        torch.testing.assert_close(speech,before);self.assertEqual(looped["sample_rate"],24000);self.assertEqual(looped["waveform"].shape,speech.shape)

    def test_mix_resamples_and_reduces_peak_only_when_needed(self):
        import torch
        import torchaudio.functional as functional
        speech=torch.ones((1,2,24))*0.9;bed=torch.ones((1,1,12))*.5
        result=mix_node.mix_audio({"waveform":speech,"sample_rate":24000},{"waveform":bed,"sample_rate":12000},0,True)
        self.assertEqual(result["waveform"].shape,speech.shape);self.assertLessEqual(result["waveform"].abs().max().item(),1)
        self.assertAlmostEqual(result["waveform"].abs().max().item(),.99,places=5)
        long=mix_node.mix_audio({"waveform":torch.zeros((1,1,3)),"sample_rate":24000},{"waveform":torch.arange(10).reshape(1,1,10).float()*.01,"sample_rate":24000},0,False)
        torch.testing.assert_close(long["waveform"],torch.tensor([[[0,.01,.02]]]))
        long_bed=torch.sin(torch.arange(10000).float()).reshape(1,1,-1)*.01
        expected=functional.resample(long_bed,12000,24000)[...,:24]
        with patch.object(functional,"resample",wraps=functional.resample)as resample:
            bounded=mix_node.mix_audio({"waveform":torch.zeros((1,1,24)),"sample_rate":24000},{"waveform":long_bed,"sample_rate":12000},0,False)
        self.assertLess(resample.call_args.args[0].shape[-1],long_bed.shape[-1]);torch.testing.assert_close(bounded["waveform"],expected)

    def test_mix_rejects_nonfinite_or_invalid_audio_settings(self):
        import torch
        audio={"waveform":torch.zeros((1,1,4)),"sample_rate":24000}
        for volume,loop in [(1,True),(-61,True),(float("nan"),True),(-18,1)]:
            with self.assertRaises(ValueError):mix_node.mix_audio(audio,audio,volume,loop)
        with self.assertRaises(ValueError):mix_node.mix_audio(audio,{"waveform":torch.full((1,1,4),float("nan")),"sample_rate":24000})


if __name__=="__main__":main(verbosity=2)
