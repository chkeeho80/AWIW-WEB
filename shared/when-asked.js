// The day a question about an earlier picture names, and what is left to look for. "지난주에 그린 고양이 어디 있지?"
// asks for a cat of last week: the day narrows the pictures, the asking itself is no part of what is on them.
const DAY=86_400_000;
const start=(at,days=0)=>{const d=new Date(at);d.setHours(0,0,0,0);d.setDate(d.getDate()+days);return d.getTime()};
const week=at=>start(at,-((new Date(at).getDay()+6)%7));
const month=(at,by=0)=>{const d=new Date(start(at));d.setDate(1);d.setMonth(d.getMonth()+by);return d.getTime()};
const days=[
  [/(?:그저께|그제|엊그제)|the day before yesterday/iu,at=>[start(at,-2),start(at,-1)]],
  [/어제|어젯밤|yesterday|last night/iu,at=>[start(at,-1),start(at)]],
  [/오늘|아까|방금|today|earlier today|just now/iu,at=>[start(at),at+DAY]],
  [/(?:저번|지난)\s*주(?!말)|last week/iu,at=>[start(week(at),-7),week(at)]],
  [/이번\s*주(?!말)|this week/iu,at=>[week(at),at+DAY]],
  [/(?:저번|지난)\s*달|last month/iu,at=>[month(at,-1),month(at)]],
  [/이번\s*달|this month/iu,at=>[month(at),at+DAY]],
  // The last month of that name, this one included.
  [/(?<!\d)(1[0-2]|[1-9])월(?!\s*\d)/u,(at,[,n])=>{const by=-((new Date(at).getMonth()+13-n)%12);return [month(at,by),month(at,by+1)]}],
];
const asking=[
  /(?:어디\s*(?:있|갔|에)|어딨|찾아|보여|꺼내|기억\s*나|뭐로|뭘로|무엇으로|무슨\s*모델|어떤\s*모델|어떻게\s*만들|언제\s*만들)\S*(?:\s*(?:줘|주세요|줄래|볼래|봐))?/giu,
  /(?:내가|우리가|전에|예전에|그때|저번에|있던|있었던|혹시)(?=\s|$)/giu,
  /(?:그린|그렸던|만든|만들었던|뽑은|뽑았던|만들었지|만들었어|만들었더라)(?=\s|$|[?.!])/giu,
  /(?:그림|사진|이미지)(?:들)?(?:은|는|이|가|을|를)?(?=\s*[?.!]*$)/giu,
  /(?:where(?:'s| is| are)|find|show me|what did i (?:make|use)|how did i make|which model|did i make|i made|pictures? of|please)/giu,
];

/** `rest` is what to look for. `from` and `to` are there only when a day was named. */
export function whenAsked(text,now=Date.now()){
  let rest=text,span;
  for(const [name,of] of days){
    const named=name.exec(rest);
    if(!named)continue;
    span=of(now,named);
    rest=rest.replace(name,' ').replace(/^\s*에(?=\s)|\s에(?=\s)/u,' ');
    break;
  }
  for(const part of asking)rest=rest.replace(part,' ');
  rest=rest.replace(/[?!.~ㅋㅎ]+/gu,' ').replace(/\s+/gu,' ').replace(/^[\s,]+|[\s,]+$/gu,'');
  return {rest,...(span?{from:span[0],to:span[1]}:{})};
}
