import type {Expression,HomeJob,HomeModel,Plan,Writer,WriterOffer} from '../../data/home.ts';

type Choice={reason:string;keep:string;use:string;model:string;tag:string};
type Reviewed={id?:string;review?:unknown;intent?:unknown};
/** What Home gets from the shell: opening an asset, and Reminique's parts, which still live in src/. */
export type HomeContext={
  openMedia(id:string,options:{mediaType:string}):void;
  /** The welcome has the window for itself: the menu and Reminique's star stay away until it is over. */
  alone(on:boolean):void;
  /** The app's folder window; null when it was closed without a choice. */
  chooseFolder(request:{signal:AbortSignal}):Promise<string|null>;
  mountAssistantPairs(options:object):{canAdvise():boolean;clear():void;sync():void;dispose():void};
  pictureChoice(plan:Partial<Plan>,models?:HomeModel[]):Choice|null;
  pictureWriter(offer:WriterOffer):{text:string;options:{id:string;title:string;best?:boolean}[]};
  writerLabel(writer?:Writer):string;
  reviewLabel(review:unknown):string;
  reviewCues(plan:Partial<Plan>,edited:boolean):unknown;
  /** Opens the review window over the page; nothing when there is nothing to review. */
  review(job:Reviewed|HomeJob,closed?:()=>void):HTMLDialogElement|undefined;
  variationPicker(document:Document,items:Expression[],english:boolean,changed:()=>void):HTMLSelectElement|null;
};
