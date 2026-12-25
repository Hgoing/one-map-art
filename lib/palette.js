// Map colors read from Minecraft 26.3 (MapColor.col). Every block id exists since 1.20.
// tier 1: bulk by hand or simple farm, 2: extra step (dyeing terracotta, Nether, silk touch), 3: costly.
// Gravity blocks and melting ice are left out on purpose.
const wool = (id, name) => [[`${id}_wool`, `${name} 양털`, '양 농장'], [`${id}_concrete`, `${name} 콘크리트`, '모래·자갈·염료']];
const terra = (id, name) => [[`${id}_terracotta`, `${name} 테라코타`, '점토를 구워 염색']];

export const COLORS = [
  { key: 'snow', hex: 'ffffff', tier: 1, blocks: [...wool('white', '하얀색'), ['snow_block', '눈 블록', '눈 내리는 곳']] },
  { key: 'light_gray', hex: '999999', tier: 1, blocks: wool('light_gray', '회백색') },
  { key: 'gray', hex: '4c4c4c', tier: 1, blocks: wool('gray', '회색') },
  { key: 'black', hex: '191919', tier: 1, blocks: [...wool('black', '검은색'), ['blackstone', '흑암', '네더'], ['coal_block', '석탄 블록', '석탄 9개']] },
  { key: 'brown', hex: '664c33', tier: 1, blocks: [['dark_oak_planks', '짙은 참나무 판자', '벌목'], ...wool('brown', '갈색')] },
  { key: 'red', hex: '993333', tier: 1, blocks: [...wool('red', '빨간색'), ['mangrove_planks', '맹그로브나무 판자', '벌목'], ['bricks', '벽돌', '점토 굽기']] },
  { key: 'orange', hex: 'd87f33', tier: 1, blocks: [...wool('orange', '주황색'), ['acacia_planks', '아카시아나무 판자', '벌목'], ['terracotta', '테라코타', '점토 굽기']] },
  { key: 'yellow', hex: 'e5e533', tier: 1, blocks: [...wool('yellow', '노란색'), ['hay_block', '건초 더미', '밀 농장'], ['bamboo_planks', '대나무 판자', '대나무 농장']] },
  { key: 'lime', hex: '7fcc19', tier: 1, blocks: [...wool('lime', '연두색'), ['melon', '수박', '수박 농장']] },
  { key: 'green', hex: '667f33', tier: 1, blocks: [...wool('green', '초록색'), ['moss_block', '이끼 블록', '뼛가루로 번식']] },
  { key: 'cyan', hex: '4c7f99', tier: 1, blocks: wool('cyan', '청록색') },
  { key: 'light_blue', hex: '6699d8', tier: 1, blocks: wool('light_blue', '하늘색') },
  { key: 'blue', hex: '334cb2', tier: 1, blocks: wool('blue', '파란색') },
  { key: 'purple', hex: '7f3fb2', tier: 1, blocks: wool('purple', '보라색') },
  { key: 'magenta', hex: 'b24cd8', tier: 1, blocks: wool('magenta', '자홍색') },
  { key: 'pink', hex: 'f27fa5', tier: 1, blocks: wool('pink', '분홍색') },
  { key: 'stone', hex: '707070', tier: 1, blocks: [['cobblestone', '조약돌', '채굴'], ['stone', '돌', '조약돌 굽기'], ['andesite', '안산암', '채굴']] },
  { key: 'deepslate', hex: '646464', tier: 1, blocks: [['cobbled_deepslate', '심층암 조약돌', '채굴']] },
  { key: 'dirt', hex: '976d4d', tier: 1, blocks: [['dirt', '흙', '삽질'], ['granite', '화강암', '채굴'], ['jungle_planks', '정글나무 판자', '벌목']] },
  { key: 'wood', hex: '8f7748', tier: 1, blocks: [['oak_planks', '참나무 판자', '벌목']] },
  { key: 'podzol', hex: '815631', tier: 1, blocks: [['spruce_planks', '가문비나무 판자', '벌목']] },
  { key: 'sand', hex: 'f7e9a3', tier: 1, blocks: [['birch_planks', '자작나무 판자', '벌목'], ['sandstone', '사암', '모래 4개']] },
  { key: 'quartz', hex: 'fffcf5', tier: 1, blocks: [['diorite', '섬록암', '채굴'], ['quartz_block', '석영 블록', '네더']] },
  { key: 'clay', hex: 'a4a8b8', tier: 1, blocks: [['clay', '점토', '물가에서 삽질']] },
  { key: 'plant', hex: '007c00', tier: 1, blocks: [['oak_leaves', '참나무 잎', '가위'], ['spruce_leaves', '가문비나무 잎', '가위']] },
  { key: 't_white', hex: 'd1b1a1', tier: 1, blocks: [['cherry_planks', '벚나무 판자', '벌목'], ...terra('white', '하얀색'), ['calcite', '방해석', '자수정 동굴']] },
  { key: 't_gray', hex: '392923', tier: 1, blocks: [['tuff', '응회암', '채굴'], ...terra('gray', '회색')] },
  { key: 'nether', hex: '700200', tier: 1, blocks: [['netherrack', '네더랙', '네더 채굴']] },

  { key: 't_orange', hex: '9f5224', tier: 2, blocks: terra('orange', '주황색') },
  { key: 't_magenta', hex: '95576c', tier: 2, blocks: terra('magenta', '자홍색') },
  { key: 't_light_blue', hex: '706c8a', tier: 2, blocks: terra('light_blue', '하늘색') },
  { key: 't_yellow', hex: 'ba8524', tier: 2, blocks: terra('yellow', '노란색') },
  { key: 't_lime', hex: '677535', tier: 2, blocks: terra('lime', '연두색') },
  { key: 't_pink', hex: 'a04d4e', tier: 2, blocks: terra('pink', '분홍색') },
  { key: 't_light_gray', hex: '876b62', tier: 2, blocks: [...terra('light_gray', '회백색'), ['mud_bricks', '진흙 벽돌', '진흙과 밀']] },
  { key: 't_cyan', hex: '575c5c', tier: 2, blocks: [...terra('cyan', '청록색'), ['mud', '진흙', '흙에 물병']] },
  { key: 't_purple', hex: '7a4958', tier: 2, blocks: terra('purple', '보라색') },
  { key: 't_blue', hex: '4c3e5c', tier: 2, blocks: terra('blue', '파란색') },
  { key: 't_brown', hex: '4c3223', tier: 2, blocks: [...terra('brown', '갈색'), ['dripstone_block', '점적석 블록', '점적석 동굴']] },
  { key: 't_green', hex: '4c522a', tier: 2, blocks: terra('green', '초록색') },
  { key: 't_red', hex: '8e3c2e', tier: 2, blocks: terra('red', '빨간색') },
  { key: 't_black', hex: '251610', tier: 2, blocks: terra('black', '검은색') },
  { key: 'crimson_stem', hex: '943f61', tier: 2, blocks: [['crimson_planks', '진홍빛 판자', '네더 벌목']] },
  { key: 'warped_stem', hex: '3a8e8c', tier: 2, blocks: [['warped_planks', '뒤틀린 판자', '네더 벌목']] },
  { key: 'warped_wart', hex: '14b485', tier: 2, blocks: [['warped_wart_block', '뒤틀린 사마귀 블록', '네더 괭이질']] },
  { key: 'grass', hex: '7fb238', tier: 2, blocks: [['grass_block', '잔디 블록', '섬세한 손길'], ['slime_block', '슬라임 블록', '슬라임볼 9개']] },
  { key: 'ice', hex: 'a0a0ff', tier: 2, blocks: [['packed_ice', '꽁꽁 언 얼음', '섬세한 손길']] },

  { key: 'wool', hex: 'c7c7c7', tier: 3, blocks: [['mushroom_stem', '버섯 자루', '섬세한 손길']] },
  { key: 'metal', hex: 'a7a7a7', tier: 3, blocks: [['iron_block', '철 블록', '철 9개']] },
  { key: 'raw_iron', hex: 'd8af93', tier: 3, blocks: [['raw_iron_block', '철 원석 블록', '철 원석 9개']] },
  { key: 'gold', hex: 'faee4d', tier: 3, blocks: [['gold_block', '금 블록', '금 9개']] },
  { key: 'lapis', hex: '4a80ff', tier: 3, blocks: [['lapis_block', '청금석 블록', '청금석 9개']] },
  { key: 'fire', hex: 'ff0000', tier: 3, blocks: [['redstone_block', '레드스톤 블록', '레드스톤 9개']] },
  { key: 'diamond', hex: '5cdbd5', tier: 3, blocks: [['prismarine_bricks', '프리즈머린 벽돌', '바다 신전']] },
  { key: 'emerald', hex: '00d93a', tier: 3, blocks: [['emerald_block', '에메랄드 블록', '에메랄드 9개']] },
];

for (const c of COLORS) c.rgb = [0, 2, 4].map(i => parseInt(c.hex.slice(i, i + 2), 16));

// MapColor.Brightness modifiers: LOW, NORMAL, HIGH. LOWEST cannot be built in survival.
export const TONES = [180, 220, 255];
export const shade = (rgb, tone) => rgb.map(v => Math.floor(v * TONES[tone] / 255));
