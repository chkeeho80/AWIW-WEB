/**
 * Words a screen's state calculation asks for: a text key of the screen's text file and its values.
 * The drawing translates it. Values named `at` (date and time), `clock` (time of day) hold ISO times and values named
 * `duration` hold seconds; the drawing writes those in the reader's language. Other values go in as they are.
 */
export type Phrase = { key: string; values?: Record<string, string | number> };
