/** What Home gets from the shell. */
export type HomeContext={
  openMedia(id:string,options:{mediaType:string}):void;
  /** The welcome has the window for itself: the menu and Reminique's star stay away until it is over. */
  alone(on:boolean):void;
  /** The app's folder window; null when it was closed without a choice. */
  chooseFolder(request:{signal:AbortSignal}):Promise<string|null>;
};
