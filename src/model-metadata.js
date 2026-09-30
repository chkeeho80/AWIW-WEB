// Present embedded facts as readable groups. This is a WEB adaptation of the
// Desktop detail hierarchy; training fields are not a copied Desktop screen.
const MAX_JSON_LENGTH = 128 * 1024;
const MAX_COLLECTION = 32;
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const own = (value, key) => record(value) && Object.hasOwn(value, key) ? value[key] : undefined;

function plain(value, limit = 240) {
  if (!['string', 'number', 'boolean'].includes(typeof value)) return '';
  if (typeof value === 'number' && !Number.isFinite(value)) return '';
  const result = String(value).replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').trim();
  if (!result || /^(?:none|null|undefined|nan)$/i.test(result) || /^[{[]/.test(result)) return '';
  return result.length > limit ? `${result.slice(0, limit)}…` : result;
}

function structured(value) {
  if (record(value) || Array.isArray(value)) return value;
  if (typeof value !== 'string' || value.length > MAX_JSON_LENGTH) return null;
  try { const parsed = JSON.parse(value); return record(parsed) || Array.isArray(parsed) ? parsed : null; }
  catch { return null; }
}

function count(value) {
  if (typeof value === 'boolean' || !plain(value)) return null;
  const number = Number(value);
  return Number.isSafeInteger(number) && number >= 0 ? number : null;
}

function resolution(value) {
  const pair = Array.isArray(value) ? value : typeof value === 'string' ? value.trim().match(/^\[?\(?\s*(\d+)\s*[,x×]\s*(\d+)\s*\)?\]?$/i)?.slice(1) : null;
  if (!pair || pair.length !== 2) return '';
  const [width, height] = pair.map(count);
  return width > 0 && height > 0 ? `${width} × ${height}` : '';
}

function architecture(value) {
  const input = plain(value);
  if (!input) return '';
  const normalized = input.toLowerCase();
  const families = [
    [/stable[-_ ]diffusion[-_ ]xl|sdxl/, 'Stable Diffusion XL'],
    [/stable[-_ ]diffusion[-_ ]v?1[-_. ]5|sd[-_ ]?1[._ ]5/, 'Stable Diffusion 1.5'],
    [/stable[-_ ]diffusion[-_ ]v?1(?:\b|_)/, 'Stable Diffusion 1'],
    [/stable[-_ ]diffusion[-_ ]v?2(?:\b|_)/, 'Stable Diffusion 2'],
    [/flux[._ -]?2/, 'FLUX.2'], [/flux[._ -]?1|flux[._ -](?:dev|schnell|krea)/, 'FLUX.1'],
    [/\banima\b/, 'Anima'], [/\bchroma\b/, 'Chroma'], [/\bern[i]?e\b/, 'Ernie'],
    [/qwen[._ -]?image[._ -]?2[._ -]?1(?:[^0-9]|$)/, 'Qwen Image 2.1'],
    [/qwen[-_ ]?image/, 'Qwen Image'], [/z[-_ ]?image[-_ ]?turbo/, 'Z-Image Turbo'], [/z[-_ ]?image/, 'Z-Image'],
  ];
  return families.find(([pattern]) => pattern.test(normalized))?.[1] || input.replace(/\/lora$/i, '');
}

function network(value) {
  const input = plain(value);
  if (/^(?:networks\.)?lora$/i.test(input)) return 'LoRA';
  if (/lycoris/i.test(input)) return 'LyCORIS';
  return input.split('.').at(-1) || '';
}

function optimizer(value) {
  return plain(value).split('(')[0].trim().split('.').at(-1) || '';
}

function software(value) {
  const parsed = structured(value);
  if (record(parsed)) return [plain(own(parsed, 'name')), plain(own(parsed, 'version'))].filter(Boolean).join(' · ');
  return plain(value);
}

function trainingTags(value) {
  const parsed = structured(value);
  if (!record(parsed)) return [];
  const totals = new Map();
  const groups = Object.entries(parsed).slice(0, MAX_COLLECTION);
  // Kohya records dataset -> {tag: count}. A flat map is also readable.
  const maps = groups.some(([, item]) => record(item)) ? groups.map(([, item]) => item).filter(record) : [parsed];
  for (const map of maps) {
    for (const [rawName, rawCount] of Object.entries(map).slice(0, 2048)) {
      const name = plain(rawName, 160), frequency = count(rawCount);
      if (!name || frequency === null || frequency === 0) continue;
      const total = (totals.get(name) || 0) + frequency;
      if (Number.isSafeInteger(total)) totals.set(name, total);
    }
  }
  return [...totals].map(([name, frequency]) => ({ name, count: frequency }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).slice(0, 40);
}

function datasets(value) {
  const parsed = structured(value);
  if (!record(parsed)) return [];
  return Object.entries(parsed).slice(0, MAX_COLLECTION).flatMap(([rawName, data]) => {
    const name = plain(rawName, 180);
    if (!name || !record(data)) return [];
    const images = count(own(data, 'img_count')), repeats = count(own(data, 'n_repeats'));
    return images === null && repeats === null ? [] : [{ name, images, repeats }];
  });
}

function buckets(value) {
  const parsed = structured(value);
  const entries = own(parsed, 'buckets');
  if (!record(entries) && !Array.isArray(entries)) return [];
  return Object.values(entries).slice(0, MAX_COLLECTION).flatMap(bucket => {
    if (!record(bucket)) return [];
    const size = resolution(own(bucket, 'resolution')), total = count(own(bucket, 'count'));
    return size && total !== null ? [{ resolution: size, count: total }] : [];
  });
}

export function readModelMetadata(item, locale = 'en-US') {
  const metadata = record(item?.metadata) ? item.metadata : {};
  const language = typeof locale === 'string' && locale.startsWith('ko') ? 'ko-KR' : 'en-US';
  const numbers = new Intl.NumberFormat(language, { maximumFractionDigits: 8 });
  const dates = new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeStyle: 'short' });
  const scalar = value => {
    const text = plain(value);
    if (!text) return '';
    if (/^(?:true|false)$/i.test(text)) return text.toLowerCase() === 'true' ? (language === 'ko-KR' ? '예' : 'Yes') : (language === 'ko-KR' ? '아니요' : 'No');
    if (/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text)) {
      const number = Number(text);
      if (!Number.isFinite(number)) return '';
      return number !== 0 && Math.abs(number) < 0.00000001 ? number.toExponential() : numbers.format(number);
    }
    return text;
  };
  const first = (...keys) => keys.map(key => own(metadata, key)).find(value => plain(value));
  const date = value => {
    const text = plain(value);
    if (!text) return '';
    const numeric = /^\d+(?:\.\d+)?$/.test(text);
    // Preserve ambiguous dates exactly rather than assuming a day/month order.
    if (!numeric && !/^\d{4}-\d{2}-\d{2}(?:T|$)/.test(text)) return text;
    const parsed = numeric ? new Date(Number(text) * 1000) : new Date(text);
    return Number.isNaN(parsed.getTime()) ? '' : dates.format(parsed);
  };
  const section = (id, titleKey, fields) => ({ id, titleKey, rows: fields.filter(([, value]) => value !== '').map(([labelKey, value]) => ({ labelKey, value })) });
  const training = structured(own(metadata, 'training_info'));
  const args = structured(own(metadata, 'ss_network_args'));
  const epoch = scalar(own(metadata, 'ss_epoch'));
  const trainerEpoch = scalar(own(training, 'epoch'));
  const steps = scalar(own(metadata, 'ss_steps'));
  const trainerSteps = scalar(own(training, 'step'));
  const sections = [
    section('model', 'metadataModel', [
      ['architecture', architecture(first('modelspec.architecture', 'ss_base_model_version'))],
      ['weightsPrecision', scalar(first('modelspec.precision')).toUpperCase()],
      ['resolution', resolution(own(metadata, 'modelspec.resolution')) || resolution(own(metadata, 'ss_resolution'))],
      ['predictionType', scalar(first('modelspec.prediction_type'))],
      ['modelDate', date(first('modelspec.date'))],
      ['software', software(own(metadata, 'software'))],
    ]),
    section('training', 'metadataTraining', [
      ['epoch', epoch], ['plannedEpochs', scalar(own(metadata, 'ss_num_epochs'))],
      ['trainingSteps', steps], ['plannedSteps', scalar(own(metadata, 'ss_max_train_steps'))],
      ['trainerEpoch', trainerEpoch && trainerEpoch !== epoch ? trainerEpoch : ''],
      ['trainerSteps', trainerSteps && trainerSteps !== steps ? trainerSteps : ''],
      ['trainingSamples', scalar(own(metadata, 'ss_num_train_images'))],
      ['regularizationSamples', scalar(own(metadata, 'ss_num_reg_images'))],
      ['trainingPrecision', scalar(own(metadata, 'ss_mixed_precision')).toUpperCase()],
      ['trainingStarted', date(own(metadata, 'ss_training_started_at'))],
      ['trainingFinished', date(own(metadata, 'ss_training_finished_at'))],
    ]),
    section('network', 'metadataNetwork', [
      ['networkModule', network(own(metadata, 'ss_network_module'))],
      ['networkRank', scalar(own(metadata, 'ss_network_dim'))],
      ['networkAlpha', scalar(own(metadata, 'ss_network_alpha'))],
      ['networkDropout', scalar(own(metadata, 'ss_network_dropout'))],
      ['convolutionRank', scalar(own(args, 'conv_dim'))],
      ['convolutionAlpha', scalar(own(args, 'conv_alpha'))],
      ['networkAlgorithm', scalar(own(args, 'algo'))],
    ]),
    section('optimization', 'metadataOptimization', [
      ['optimizer', optimizer(own(metadata, 'ss_optimizer'))],
      ['learningRate', scalar(own(metadata, 'ss_learning_rate'))],
      ['unetLearningRate', scalar(own(metadata, 'ss_unet_lr'))],
      ['textEncoderLearningRate', scalar(own(metadata, 'ss_text_encoder_lr'))],
      ['lrScheduler', scalar(own(metadata, 'ss_lr_scheduler'))],
      ['totalBatchSize', scalar(own(metadata, 'ss_total_batch_size'))],
      ['batchSize', scalar(own(metadata, 'ss_batch_size'))],
      ['batchSizePerDevice', scalar(own(metadata, 'ss_batch_size_per_device'))],
      ['gradientAccumulation', scalar(own(metadata, 'ss_gradient_accumulation_steps'))],
      ['gradientCheckpointing', scalar(own(metadata, 'ss_gradient_checkpointing'))],
    ]),
  ].filter(group => group.rows.length);
  return {
    sections,
    tags: trainingTags(own(metadata, 'ss_tag_frequency')),
    datasets: datasets(own(metadata, 'ss_dataset_dirs')),
    buckets: buckets(own(metadata, 'ss_bucket_info')),
    notes: [...new Set(['notes', 'ss_training_comment'].map(key => plain(own(metadata, key), 2000)).filter(Boolean))],
  };
}
