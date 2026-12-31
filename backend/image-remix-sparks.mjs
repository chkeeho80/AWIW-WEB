// Where a picture can go when no connected AI thinks of it: [Korean name, English name, the scene]. How a scene is joined
// to the picture is in image-remix-workflow.mjs.
export const SPARKS = {
  place: [
    ['바닷속', 'Under the sea', 'on a sunlit sea floor, turquoise water, coral and tall kelp, small silver fish drifting past, bubbles rising'],
    ['사막 한가운데', 'Mid-desert', 'among huge wind-shaped orange dunes under a hard blue sky, sand blowing off the crests'],
    ['깊은 숲', 'Deep forest', 'on a mossy forest floor between giant old trees, ferns, sunbeams through mist'],
    ['우주 정거장', 'Space station', 'inside a white space station, the blue curve of the Earth filling a round window, small things floating weightless'],
    ['오래된 도서관', 'Old library', 'between towering wooden bookshelves, ladders, open books on the floor, dust in a shaft of window light'],
    ['한밤의 놀이공원', 'Night fairground', 'at a fairground at night, a lit carousel and strings of coloured bulbs, wet ground mirroring them'],
    ['온실', 'Greenhouse', 'in a steamy Victorian glasshouse crowded with palms, orchids and hanging vines, water drops on the panes'],
    ['지하철', 'Subway', 'in an empty subway carriage, rows of seats, tunnel lights streaking past the dark windows'],
    ['화산 옆', 'By a volcano', 'on black volcanic rock beside a glowing river of lava, embers in the air, smoke lit red'],
    ['시장 골목', 'Market alley', 'in a crowded old market alley, awnings, piles of oranges and spices, steam from food stalls'],
  ],
  'time and light': [
    ['오로라 밤', 'Aurora night', 'at deep night under a huge green and violet aurora and thick stars, everything edged with cold green light'],
    ['불타는 노을', 'Burning sunset', 'at sunset, the whole sky orange and crimson, a huge low sun behind, long black shadows'],
    ['한낮의 땡볕', 'High noon', 'at blazing noon, bleached bright ground, short hard shadows, a deep blue cloudless sky'],
    ['촛불 하나', 'One candle', 'in complete darkness with one candle close by, warm light on one side, the rest swallowed by black'],
    ['네온 밤', 'Neon night', 'at night under pink and blue neon tubes, wet surfaces throwing the colours back'],
    ['보름달 아래', 'Full moon', 'under an enormous full moon low on the horizon, silver light, thin clouds crossing it'],
    ['새벽 안개', 'Dawn mist', 'at first dawn, thick white mist up to the knees, pale pink sky, shapes fading behind'],
    ['정전된 도시', 'Blackout', 'in a blacked-out night lit only by a single car headlight beam from the side, dust in the beam'],
    ['불꽃놀이', 'Fireworks', 'at night under huge bursting fireworks, red and gold sparks falling, light flickering on everything'],
  ],
  'season or weather': [
    ['벚꽃 봄', 'Cherry blossom', 'in full spring under cherry trees in bloom, pink petals blowing everywhere and lying thick on the ground'],
    ['여름 소나기', 'Summer downpour', 'in a heavy summer downpour, big drops bouncing off everything, puddles, bright green leaves, sun behind the rain'],
    ['단풍 가을', 'Red autumn', 'in deep autumn, blazing red and yellow maples, leaves whirling in the wind and covering the ground'],
    ['함박눈', 'Heavy snow', 'in thick falling snow, deep white drifts, big flakes in the foreground, breath steaming'],
    ['폭풍 전', 'Before the storm', 'just before a storm, towering black clouds, grass flattened by wind, a branch of lightning far away'],
    ['꽃 핀 들판', 'Flower meadow', 'in a high summer meadow of poppies and daisies up to the waist, butterflies, white clouds'],
    ['얼어붙은 호수', 'Frozen lake', 'on a frozen lake of clear blue ice with white cracks running far away, low winter sun'],
    ['무지개 뜬 뒤', 'After the rain', 'right after rain, a full double rainbow, everything dripping and shining, clouds breaking open'],
  ],
  'art medium': [
    ['목판화', 'Woodblock print', 'a hand-pulled Japanese woodblock print: carved black outlines, flat areas of indigo, vermilion and cream, visible paper grain'],
    ['수채화', 'Watercolour', 'a loose watercolour: wet blooming washes, white paper left bare, soft pencil lines showing through'],
    ['유화', 'Oil painting', 'a thick oil painting: heavy palette-knife strokes, ridges of paint catching the light, canvas weave at the edges'],
    ['점토 인형', 'Claymation', 'a stop-motion clay scene: everything modelled in plasticine, fingerprints in the clay, tiny handmade set'],
    ['종이 공예', 'Paper craft', 'a layered paper-cut diorama: every shape cut from coloured card, crisp edges, small shadows between the layers'],
    ['스테인드글라스', 'Stained glass', 'a stained glass window: pieces of glowing coloured glass joined by black lead lines, light shining through'],
    ['애니메이션', 'Anime still', 'a hand-drawn animation film still: clean ink lines, flat cel shading, a painted background'],
    ['자수', 'Embroidery', 'an embroidery on linen: every shape filled with dense coloured stitches, loose thread ends, fabric texture'],
    ['연필 스케치', 'Pencil sketch', 'a graphite drawing on rough paper: hatching, smudged shadows, unfinished edges'],
    ['픽셀 아트', 'Pixel art', 'pixel art for an old game: large square pixels, a small bright palette, no smooth edges'],
  ],
  size: [
    ['손바닥만 하게', 'Palm-sized', 'tiny as a toy on a rough wooden table beside a steaming mug that towers over it, a huge blurred room behind'],
    ['산만큼 크게', 'Big as a mountain', 'gigantic, rising above a whole town with clouds around the shoulders, houses and streets tiny at the feet'],
    ['유리병 속', 'In a bottle', 'tiny inside a corked glass bottle standing on a windowsill, a miniature world around it, reflections on the glass'],
    ['찻잔 속', 'In a teacup', 'tiny in a porcelain teacup, tea rippling around, the rim like a high wall, a giant spoon beside it'],
    ['도시 위 거인', 'City giant', 'as tall as the skyscrapers of a big city, traffic flowing between the feet, birds circling at eye height'],
    ['풀잎 사이', 'Among grass blades', 'as small as an ant between giant blades of grass, dew drops as big as the head, a ladybird passing'],
  ],
  'distance or viewpoint': [
    ['아주 멀리서', 'From far away', 'seen from very far, tiny and alone in an immense empty landscape that fills almost the whole frame'],
    ['하늘에서', 'From the sky', 'seen straight down from high above, small on the ground with a long shadow, patterns of the land around'],
    ['코앞에서', 'Right up close', 'in an extreme close-up, the camera a hand away: only the face or front of it fits, running out of the frame on every side, every fibre and pore sharp, the rest melted away'],
    ['발밑에서', 'From below', 'in a worm\'s-eye view, standing upright in the open, the camera flat on the ground right in front with a very wide lens: what touches the ground is huge and near, the top is small and far above, only a sky full of clouds behind'],
    ['열쇠 구멍으로', 'Through a keyhole', 'seen through an old keyhole, a small bright view in the middle of a wide black frame'],
    ['물웅덩이에 비친', 'In a puddle', 'seen as an upside-down reflection in a street puddle, ripples crossing it, wet asphalt around'],
  ],
  era: [
    ['1920년대', 'The 1920s', 'in the 1920s, art deco brass and velvet, small tables with glowing lamps, a haze of smoke in an amber spotlight'],
    ['중세 성', 'Medieval castle', 'in a medieval castle hall, torches on stone walls, long banners, straw on the floor, a narrow window of daylight'],
    ['먼 미래', 'Far future', 'far in the future, a clean white city of glass towers and gardens, silent flying vehicles, two moons in the sky'],
    ['80년대 오락실', '80s arcade', 'in a dark 1980s arcade, rows of glowing game cabinets, purple carpet, coloured light on everything'],
    ['고대 신전', 'Ancient temple', 'in an ancient ruined temple, broken marble columns, ivy, sun falling through the fallen roof'],
    ['서부 시대', 'Wild West', 'on the dusty main street of a wooden frontier town, a saloon, hitching posts, tumbleweed, burning sun'],
    ['공룡 시대', 'Age of dinosaurs', 'in a steaming prehistoric jungle, giant ferns, a long-necked dinosaur passing behind, a smoking volcano far off'],
  ],
  material: [
    ['유리로 된', 'Made of glass', 'clear blown glass through and through, light bending through it and throwing coloured patches on the ground'],
    ['얼음 조각', 'Ice sculpture', 'carved from one block of clear ice, wet shining edges, drops falling, cold blue light inside'],
    ['황금으로 된', 'Made of gold', 'solid polished gold, warm reflections of the surroundings sliding over the surface'],
    ['종이접기', 'Origami', 'folded from one sheet of paper, sharp creases and flat planes, standing on a plain table'],
  ],
  moment: [
    ['바람이 확', 'A gust of wind', 'at the moment a huge gust hits: cloth, hair and loose things torn sideways, leaves and paper flying past'],
    ['공중에 떠서', 'Floating', 'the moment gravity stops: floating a metre above the ground, small stones, water drops and loose things hanging around'],
    ['물보라', 'Splash', 'at the instant of a great splash, a crown of water frozen in the air all around, every drop sharp'],
    ['잔치', 'Party', 'in the middle of a wild party, confetti and streamers in the air, balloons, warm lights, a long table of cakes'],
    ['비눗방울', 'Soap bubbles', 'surrounded by hundreds of shimmering soap bubbles, some as big as a head, rainbow light on them'],
    ['잠든 사이', 'Asleep', 'fast asleep, curled up under a soft blanket, a quiet blue night, one small lamp left on'],
  ],
};
/** Six kinds by lot, and one thing of each that was not there yet. */
export function drawSparks(count, avoid = [], random = Math.random) {
  const lot = rows => { const left = [...rows]; for (let at = left.length - 1; at > 0; at--) { const other = Math.floor(random() * (at + 1)); [left[at], left[other]] = [left[other], left[at]]; } return left; };
  const used = new Set(avoid), fresh = row => !used.has(row[0]) && !used.has(row[1]);
  return lot(Object.keys(SPARKS)).slice(0, count).map(kind => { const row = lot(SPARKS[kind]).sort((a, b) => fresh(b) - fresh(a))[0]; return { kind, ko: row[0], en: row[1], scene: row[2] }; });
}
