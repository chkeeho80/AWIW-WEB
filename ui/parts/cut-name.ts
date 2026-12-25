/** A cut's title without the number it starts with ("C3 shower", "2 At the counter"): the number stands beside it already. */
export const cutName = (title = '') => title.replace(/^\s*(?:C\d{1,3}[a-z]?(?:-\d+[a-z]?)?\s*[·:.-]?\s*|\d{1,2}\s+)/i, '').trim() || title;
