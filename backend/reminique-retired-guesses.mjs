// Guessing which result a person would pick was removed on 2026-12-27.
// Drop its tables together with every trigger that still writes to them:
// a trigger left on a live table would fail the next exclusion or cleanup.
const tables=['memory_image_choices','memory_image_judgments','memory_choice_confidence','memory_choice_alternatives',
  'memory_choice_features','memory_choice_reviews','memory_choice_advice','memory_choice_purposes',
  'memory_video_choices','memory_music_choices','memory_voice_choices','memory_sfx_choices',
  'memory_canvas_forecasts','memory_use_predictions','memory_pair_uses','memory_pair_outcomes'];

export function retireGuesses(db){
  const schema=db.prepare('SELECT type,name,sql FROM sqlite_schema').all();
  const old=schema.filter(r=>r.type==='table'&&tables.includes(r.name)).map(r=>r.name);
  if(!old.length)return;
  const uses=new RegExp('\\b('+old.join('|')+')\\b');
  // The caller may already be inside its own transaction.
  db.exec('SAVEPOINT retire_guesses');
  try{
    for(const {type,name,sql} of schema)if(type==='trigger'&&uses.test(sql))db.exec(`DROP TRIGGER "${name}"`);
    for(const name of old)db.exec(`DROP TABLE "${name}"`);
    db.exec('RELEASE retire_guesses');
  }catch(error){db.exec('ROLLBACK TO retire_guesses; RELEASE retire_guesses');throw error;}
}
