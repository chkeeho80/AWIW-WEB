"""No weights needed: official bundle isolation and native encoder/latent semantics."""
import importlib.util
import sys
from pathlib import Path
from types import SimpleNamespace
from unittest import TestCase, main
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1] / 'resources/awiw-comfy-nodes'
sys.dont_write_bytecode = True
sys.path.insert(0, str(ROOT))
def load(name):
    spec = importlib.util.spec_from_file_location('test_qwen21_' + name, ROOT / 'features' / name / '__init__.py')
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module
MODEL = load('ModelStudio')
ENCODER = load('PromptEncoder')
LATENT = load('EmptyLatentStudio')
SAMPLER = load('SamplerStudio')

class Qwen21Tests(TestCase):
    def snapshot(self, assets):
        spec = next(s for s in MODEL.BUILTIN_PROFILE_SPECS if s['id'] == 'builtin:qwen-image-2.1')
        with patch.object(MODEL.importlib.util, 'find_spec', return_value=object()):
            return MODEL._profile_snapshot(spec, assets)

    def test_both_precisions_and_independent_mixes_resolve_exact_nested_catalog_names(self):
        for model_precision in ['int8_convrot', 'bf16']:
            for encoder_precision in ['int8_convrot', 'bf16']:
                with self.subTest(model=model_precision, encoder=encoder_precision):
                    model = f'QWEN\\official\\qwen_image_2.1_{model_precision}.safetensors'
                    encoder = f'Qwen/nested/qwen3vl_8b_{encoder_precision}.safetensors'
                    vae = 'Qwen/2.1/qwen_image_2.1_vae_bf16.safetensors'
                    result = self.snapshot({'diffusion_models': [model], 'text_encoders': [encoder], 'vae': [vae]})
                    self.assertEqual(result['status'], 'ready')
                    self.assertEqual(result['suggested_settings']['diffusion_name'], model)
                    self.assertEqual(result['suggested_settings']['encoder_names'], [encoder])
                    self.assertEqual(result['suggested_settings']['vae_name'], vae)

    def test_both_installed_precisions_prefer_int8_for_each_component(self):
        model = 'INT8/qwen_image_2.1_int8_convrot.safetensors'
        encoder = 'INT8\\qwen3vl_8b_int8_convrot.safetensors'
        result = self.snapshot({
            'diffusion_models': ['BF16/qwen_image_2.1_bf16.safetensors', model],
            'text_encoders': ['BF16/qwen3vl_8b_bf16.safetensors', encoder],
            'vae': ['qwen_image_2.1_vae_bf16.safetensors'],
        })
        self.assertEqual(result['status'], 'ready')
        self.assertEqual(result['suggested_settings']['diffusion_name'], model)
        self.assertEqual(result['suggested_settings']['encoder_names'], [encoder])

    def test_same_precision_duplicates_remain_ambiguous_without_falling_back(self):
        for category, prefix, component in [('diffusion_models', 'qwen_image_2.1', 'model'), ('text_encoders', 'qwen3vl_8b', 'encoders')]:
            for precision in ['int8_convrot', 'bf16']:
                with self.subTest(category=category, precision=precision):
                    assets = {'diffusion_models': ['qwen_image_2.1_bf16.safetensors'], 'text_encoders': ['qwen3vl_8b_bf16.safetensors'], 'vae': ['qwen_image_2.1_vae_bf16.safetensors']}
                    duplicates = [f'A/{prefix}_{precision}.safetensors', f'B\\{prefix}_{precision}.safetensors']
                    assets[category] = duplicates + ([f'{prefix}_bf16.safetensors'] if precision == 'int8_convrot' else [])
                    result = self.snapshot(assets)
                    self.assertEqual(result['status'], 'ambiguous')
                    self.assertIsNone(result['suggested_settings'])
                    state = result['components'][component]
                    if component == 'encoders': state = state[0]
                    self.assertEqual(set(state['candidates']), set(duplicates))

    def test_bf16_support_does_not_accept_4b_or_prefixed_similar_filenames(self):
        valid = {'diffusion_models': ['qwen_image_2.1_bf16.safetensors'], 'text_encoders': ['qwen3vl_8b_bf16.safetensors'], 'vae': ['qwen_image_2.1_vae_bf16.safetensors']}
        for category, filename in [('text_encoders', 'qwen3vl_4b_bf16.safetensors'), ('text_encoders', 'custom_qwen3vl_8b_bf16.safetensors'), ('diffusion_models', 'custom_qwen_image_2.1_bf16.safetensors')]:
            with self.subTest(filename=filename):
                result = self.snapshot({**valid, category: [filename]})
                self.assertEqual(result['status'], 'missing')
                self.assertIsNone(result['suggested_settings'])

    def test_new_bundle_never_matches_old_qwen_encoder_or_vae(self):
        spec = next(s for s in MODEL.BUILTIN_PROFILE_SPECS if s['id'] == 'builtin:qwen-image-2.1')
        old = next(s for s in MODEL.BUILTIN_PROFILE_SPECS if s['id'] == 'builtin:qwen-image')
        assets = {'diffusion_models':['qwen_image_2.1_int8_convrot.safetensors','qwen_image_fp8_e4m3fn.safetensors'],
                  'text_encoders':['qwen_2.5_vl_7b_fp8_scaled.safetensors'],'vae':['qwen_image_vae.safetensors']}
        with patch.object(MODEL.importlib.util, 'find_spec', return_value=object()):
            self.assertEqual(MODEL._profile_snapshot(spec,assets)['status'],'missing')
            self.assertEqual(MODEL._profile_snapshot(old,assets)['status'],'ready')
            assets['text_encoders'].append('qwen3vl_8b_int8_convrot.safetensors')
            assets['vae'].append('qwen_image_2.1_vae_bf16.safetensors')
            result=MODEL._profile_snapshot(spec,assets)
            self.assertEqual(result['status'],'ready')
            self.assertEqual(result['suggested_settings']['clip_type'],'qwen_image')
        with patch.object(MODEL.importlib.util, 'find_spec', return_value=None):
            result=MODEL._profile_snapshot(spec,assets)
            self.assertEqual(result['status'],'unsupported_runtime')
            self.assertIsNone(result['suggested_settings'])

    def test_only_actual_qwen21_tokenizer_receives_native_text_options(self):
        class QwenImage21Tokenizer: pass
        class Subclass(QwenImage21Tokenizer): pass
        for tokenizer, expected in [(Subclass(),{'images':[],'keep_vision':True,'prevent_empty_text':True}), (object(),{})]:
            calls=[]
            clip=SimpleNamespace(tokenizer=tokenizer, tokenize=lambda text,**kw:calls.append((text,kw)) or text, encode_from_tokens_scheduled=lambda value:value)
            output=ENCODER._execute_prompt_encoder(clip,'positive','','normal')
            self.assertEqual(calls,[('positive',expected),('',expected)])
            self.assertEqual(output['result'][:2],('positive',''))

    def test_latent_family_uses_64_channels_and_downscale_16(self):
        spec=LATENT._FAMILY_SPECS['qwen_image_21']
        self.assertEqual(spec.shape(1024,1536,1),(1,64,96,64))
        self.assertEqual(spec.metadata(),{'downscale_ratio_spacial':16})
        self.assertEqual(LATENT._FAMILY_SPECS['krea2_qwen_wan_image'].shape(1024,1536,1),(1,16,1,192,128))

    def test_sampler_baseline_is_exact_source_only(self):
        spec=next(s for s in SAMPLER.OFFICIAL_BUILTIN_SPECS if s['id']=='builtin:comfyui-official-qwen-image-2.1')
        self.assertEqual(spec['settings'],{'steps':25,'cfg':1.0,'sampler_name':'euler','scheduler':'simple','denoise':1.0})
        self.assertEqual(spec['match'],{'exact_sources':['qwen_image_2.1_int8_convrot.safetensors','qwen_image_2.1_bf16.safetensors'],'families':[]})
        manual = {**spec['settings'], 'steps': 7}
        with patch.object(SAMPLER, '_library_snapshot', return_value={'presets': [{**spec, 'builtin': True}], 'bindings': {}}):
            for source, expected in [('Qwen/2.1/qwen_image_2.1_int8_convrot.safetensors', 'exact_source'), ('Qwen\\2.1\\qwen_image_2.1_bf16.safetensors', 'exact_source'), ('qwen_image_fp8_e4m3fn.safetensors', 'fallback'), ('custom_qwen_image_2.1_bf16.safetensors', 'fallback')]:
                with self.subTest(source=source):
                    result = SAMPLER._resolve_profile(mode='auto', preset='', manual=manual, descriptor={'source': source, 'source_key': None, 'family': 'QwenImage21'}, preview_enabled=True)
                    self.assertEqual(result['status'], expected)
                    self.assertEqual(result['steps'], 25 if expected == 'exact_source' else 7)

if __name__ == '__main__': main()
