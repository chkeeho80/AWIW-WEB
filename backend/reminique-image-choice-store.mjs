import { independentChoice } from './reminique-choice-origin.mjs';

// These two positions were known BEFORE the pick. They are not extra
// judgments or training examples. No attempt to reconstruct older trials.
export function setupChoiceReview(db){
  db.exec(`CREATE TABLE IF NOT EXISTS memory_choice_reviews(
    seq INTEGER PRIMARY KEY, review TEXT NOT NULL);
    CREATE TRIGGER IF NOT EXISTS memory_choice_review_drop AFTER DELETE ON memory_image_choices BEGIN
      DELETE FROM memory_choice_reviews WHERE seq=OLD.seq OR EXISTS(
        SELECT 1 FROM json_each(review,'$.support') WHERE value=OLD.seq);
    END;`);
}

export function saveChoiceReview(db,seq,trial){
  const {review}=trial;
  if(!review||!independentChoice(trial))return;
  // The person can withdraw a supporting comparison while a preview is open.
  const json=JSON.stringify(review);
  db.prepare(`INSERT INTO memory_choice_reviews
    SELECT ?,? WHERE NOT EXISTS (SELECT 1 FROM json_each(?,'$.support')
      WHERE value NOT IN (SELECT seq FROM memory_image_choices))`).run(seq,json,json);
}
