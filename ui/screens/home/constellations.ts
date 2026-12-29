// Well-known constellations for Home's sky. Each star is [right ascension in
// hours, declination in degrees, visual magnitude, colour: r red, o orange,
// y yellow, none for white or blue-white], rounded J2000 positions of
// the bright stars; lines join star indexes the way star charts usually draw
// them. Precision only needs to make the figure recognisable.
type Star=readonly [hours:number,degrees:number,magnitude:number,colour?:'r'|'o'|'y'];
type Constellation={id:string;ko:string;en:string;stars:Star[];lines:[number,number][]};
export const CONSTELLATIONS:Constellation[]=[
  { id: 'big-dipper', ko: '북두칠성', en: 'The Big Dipper',
    stars: [[11.062, 61.75, 1.8, 'o'], [11.031, 56.38, 2.4], [11.897, 53.69, 2.4], [12.257, 57.03, 3.3], [12.900, 55.96, 1.8], [13.399, 54.93, 2.2], [13.792, 49.31, 1.9]],
    lines: [[0, 1], [1, 2], [2, 3], [3, 0], [3, 4], [4, 5], [5, 6]] },
  { id: 'orion', ko: '오리온자리', en: 'Orion',
    stars: [[5.585, 9.93, 3.4], [5.919, 7.41, 0.5, 'r'], [5.419, 6.35, 1.6], [5.679, -1.94, 1.8], [5.604, -1.20, 1.7], [5.533, -0.30, 2.2], [5.796, -9.67, 2.1], [5.242, -8.20, 0.1]],
    lines: [[0, 1], [0, 2], [1, 2], [1, 3], [2, 5], [3, 4], [4, 5], [3, 6], [5, 7]] },
  { id: 'cassiopeia', ko: '카시오페이아자리', en: 'Cassiopeia',
    stars: [[0.153, 59.15, 2.3], [0.675, 56.54, 2.2, 'o'], [0.945, 60.72, 2.2], [1.430, 60.24, 2.7], [1.907, 63.67, 3.4]],
    lines: [[0, 1], [1, 2], [2, 3], [3, 4]] },
  { id: 'cygnus', ko: '백조자리', en: 'Cygnus',
    stars: [[20.690, 45.28, 1.3], [20.370, 40.26, 2.2, 'y'], [19.938, 35.08, 3.9], [19.512, 27.96, 3.1, 'y'], [20.770, 33.97, 2.5], [19.750, 45.13, 2.9]],
    lines: [[0, 1], [1, 2], [2, 3], [4, 1], [1, 5]] },
  { id: 'scorpius', ko: '전갈자리', en: 'Scorpius',
    stars: [[16.091, -19.81, 2.6], [16.006, -22.62, 2.3], [15.981, -26.11, 2.9], [16.353, -25.59, 2.9], [16.490, -26.43, 1.0, 'r'], [16.598, -28.22, 2.8], [16.836, -34.29, 2.3], [16.864, -38.05, 3.0],
      [16.910, -42.36, 3.6], [17.202, -43.24, 3.3], [17.622, -43.00, 1.9], [17.793, -40.13, 3.0], [17.708, -39.03, 2.4], [17.560, -37.10, 1.6]],
    lines: [[0, 1], [1, 2], [1, 3], [3, 4], [4, 5], [5, 6], [6, 7], [7, 8], [8, 9], [9, 10], [10, 11], [11, 12], [12, 13]] },
  { id: 'leo', ko: '사자자리', en: 'Leo',
    stars: [[9.764, 23.77, 3.0], [9.879, 26.01, 3.9], [10.278, 23.42, 3.4], [10.333, 19.84, 2.0, 'o'], [10.122, 16.76, 3.5], [10.140, 11.97, 1.4], [11.235, 20.52, 2.6], [11.237, 15.43, 3.3], [11.818, 14.57, 2.1]],
    lines: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [3, 6], [6, 8], [8, 7], [7, 5], [6, 7]] },
  { id: 'lyra', ko: '거문고자리', en: 'Lyra',
    stars: [[18.616, 38.78, 0.0], [18.746, 37.61, 4.4], [18.835, 33.36, 3.5], [18.982, 32.69, 3.3], [18.908, 36.90, 4.3], [18.739, 39.67, 4.7]],
    lines: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 1], [0, 5]] },
  { id: 'gemini', ko: '쌍둥이자리', en: 'Gemini',
    stars: [[7.577, 31.89, 1.6], [7.755, 28.03, 1.1, 'o'], [7.186, 30.25, 4.4], [6.732, 25.13, 3.0], [6.383, 22.51, 2.9], [7.335, 21.98, 3.5], [7.068, 20.57, 3.8], [6.629, 16.40, 1.9]],
    lines: [[0, 1], [0, 2], [2, 3], [3, 4], [1, 5], [5, 6], [6, 7]] },
  { id: 'little-dipper', ko: '작은곰자리', en: 'Ursa Minor',
    stars: [[2.530, 89.26, 2.0], [17.537, 86.59, 4.4], [16.766, 82.04, 4.2], [15.734, 77.79, 4.3], [14.845, 74.16, 2.1, 'o'], [15.345, 71.83, 3.0], [16.292, 75.76, 5.0]],
    lines: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 3]] },
  { id: 'crux', ko: '남십자자리', en: 'Crux',
    stars: [[12.519, -57.11, 1.6, 'r'], [12.443, -63.10, 0.8], [12.795, -59.69, 1.3], [12.252, -58.75, 2.8]],
    lines: [[0, 1], [2, 3]] },
];

/** The hour of right ascension in the middle of a figure; hours go round at 24. */
export function middleHours(stars:readonly Star[]){
  const x=stars.reduce((sum,[hours])=>sum+Math.cos(hours*Math.PI/12),0),y=stars.reduce((sum,[hours])=>sum+Math.sin(hours*Math.PI/12),0);
  return (Math.atan2(y,x)*12/Math.PI+24)%24;
}
type Vector=[number,number,number];
const dot=(a:Vector,b:Vector)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
/** Flat positions of a constellation as seen from Earth: projected onto the plane touching the sky at its middle, east left and north up. */
export function constellationShape(figure:Constellation){
  const vectors=figure.stars.map(([hours,degrees]):Vector=>{
    const a=hours*Math.PI/12,d=degrees*Math.PI/180;
    return [Math.cos(d)*Math.cos(a),Math.cos(d)*Math.sin(a),Math.sin(d)];
  });
  const sum=vectors.reduce(([x,y,z],v)=>[x+v[0],y+v[1],z+v[2]],[0,0,0]),length=Math.hypot(...sum);
  const [x,y,z]=sum.map(v=>v/length) as Vector,flat=Math.hypot(x,y)||1;
  const east:Vector=[-y/flat,x/flat,0],north:Vector=[-z*east[1],z*east[0],x*east[1]-y*east[0]];
  return vectors.map((v,i)=>{
    const along=dot(v,[x,y,z]),[,,magnitude,colour]=figure.stars[i]!;
    return {x:-dot(v,east)/along,y:-dot(v,north)/along,magnitude,colour};
  });
}
