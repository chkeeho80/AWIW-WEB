/** What the real sky is doing now: which constellations stand high in the evening, and whether a meteor shower is at its peak. */
const DAY=864e5,rad=Math.PI/180;
const around=(degrees:number)=>((degrees%360)+540)%360-180;

/** Where the sun stands among the stars, in degrees (J2000). Good to about a hundredth of a degree. */
function sunLongitude(at=Date.now()){
  const days=at/DAY-10957.5,mean=(357.528+.9856003*days)*rad;
  return (((280.46+.98560910*days+1.915*Math.sin(mean)+.02*Math.sin(2*mean))%360)+360)%360;
}
/** How likely a constellation is to show itself: the closer it comes to its highest point around nine in the evening, the likelier. */
export function eveningWeight(hours:number,at=Date.now()){
  const highest=sunLongitude(at)+135;
  return .06+Math.max(0,Math.cos(around(hours*15-highest)*rad))**2;
}

// The strong yearly showers: where the sun stands at their peak, and how many meteors an hour a perfect sky shows then.
// From the working list of the International Meteor Organization's 2027 calendar.
const SHOWERS:[name:string,sun:number,hourly:number][]=[['quadrantids',283.15,80],['lyrids',32.32,18],['eta-aquariids',45.5,50],
  ['perseids',140,110],['orionids',208,20],['leonids',235.27,15],['geminids',262.2,150],['ursids',270.7,10]];
/** The shower at its peak now, from three quarters of a day before to as long after. */
export function showerNow(at=Date.now()){
  const sun=sunLongitude(at),found=SHOWERS.find(([,peak])=>Math.abs(around(sun-peak))<.75);
  return found&&{name:found[0],hourly:found[2]};
}
