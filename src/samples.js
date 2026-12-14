// Original pixel designs. The same paint-job commands drive the preview and the editor.
function design(name, n, palette, draw) {
  const commands = [];
  let layerId;
  const layer = (id, label) => {
    layerId = id;
    commands.push({ type: 'layer.add', id, name: label });
  };
  const box = (x, y, width, height, color) => commands.push({
    type: 'shape.rect', x, y, width, height, fill: '#' + palette[color] + 'FF', layerId
  });
  const sprite = (x, y, rows) => {
    const pixels = [];
    rows.forEach((row, j) => [...row].forEach((c, i) => {
      if (c !== '.') pixels.push({ x: x + i, y: y + j, color: '#' + palette[c] + 'FF' });
    }));
    commands.push({ type: 'pixel.setMany', layerId, pixels });
  };
  draw({ layer, box, sprite });
  return {
    schemaVersion: 'paint-job/1', jobId: name, idempotencyKey: name, rendererProfile: 'pixel-v0.1',
    source: { kind: 'blank', documentId: name, width: n, height: n, mode: 'pixel', background: 'transparent', colorSpace: 'srgb' },
    batches: [{ batchId: 'illustrate', expectedRevision: 0, commands }],
    output: { assetId: name, revisionId: 'v001', publishMode: 'pull_request', reviewStatus: 'candidate' },
    checks: { width: n, height: n, maxOpaqueColors: Object.keys(palette).length }
  };
}

export function nightCat() {
  return design('night-cat', 40, {
    a:'273461', b:'394D86', c:'566BAD', d:'827FB6', e:'DF96A3', f:'FFCC96',
    k:'151D36', s:'2A3964', t:'486394', h:'719ACA', p:'C38292', w:'FFF3C3',
    g:'FFB954', m:'C44037', r:'F0693F', y:'FFDA73', u:'9DE1D3'
  }, ({ layer, box, sprite }) => {
    layer('sky', '夜空と月');
    for (const [y, height, c] of [[0,7,'a'],[7,6,'b'],[13,6,'c'],[19,4,'d'],[23,4,'e'],[27,13,'f']]) box(0,y,40,height,c);
    sprite(24,3,[
      '...wwww....','..wwww.....','.wwww......','wwww.......','wwww.......',
      'wwww......w','wwwww....ww','.wwwwwwwww.','..wwwwwww..','...wwwww...'
    ]);
    for (const [x,y] of [[2,6],[5,2],[11,8],[15,3],[20,10],[31,2],[37,5],[35,14],[7,15],[1,11],[29,16]]) box(x,y,1,1,'w');
    for (const [x,y] of [[6,7],[17,4],[35,8]]) sprite(x,y,['.h.','hwh','.h.']);
    for (const [x,y,len] of [[0,18,6],[4,17,6],[30,19,7],[36,18,4],[24,21,7],[0,23,9]]) box(x,y,len,1,'e');
    layer('roofs', '屋根と街明かり');
    for (const [x,y,width] of [[0,26,5],[5,29,5],[10,25,5],[15,28,9],[24,24,5],[29,27,6],[35,22,5]]) {
      box(x,y,width,40-y,'b');
      box(x,y,width,1,'s');
      for (let i=1;i<width;i+=2) {
        box(x+i,y+2,1,1,i===3?'w':'g');
        box(x+i,y+5,1,1,'d');
      }
    }
    box(36,19,2,3,'s'); box(37,17,1,3,'s'); box(37,17,1,1,'g');
    box(0,34,40,6,'k'); box(0,34,40,1,'h'); box(0,35,40,2,'t');
    for (let i=0;i<40;i+=8) {
      box(i,34,2,3,'s'); box(i+3,38,4,1,'t'); box(i+4,39,2,1,'s');
    }
    box(5,34,23,1,'k');
    layer('cat', '夜番の猫');
    sprite(3,10,[
      '.....kk...........kk......',
      '.....khk.........khk......',
      '.....kthk.......khtk......',
      '.....ktptkkkkkkktttk......',
      '.....kspstttttttsssk......',
      '.....kssttsssssssssk......',
      '....kttssssssskssskkk.....',
      '....ktsssssskkkssskkk.....',
      '....ksssssskywkksskywk....',
      '....ksssssskgwkksskgwk....',
      '....ktssshsskkksssskksk...',
      '.....kttsssssssskpkssk....',
      '......kkssssskskkkksk.....',
      '.......kkkkkkkkkkkkk......',
      '........kttsssssskk.......',
      '.......kttsssssssksk......',
      '......kttssssssssksk......',
      '......ktssssssssskssk.....',
      '..kk..kssssttsssskssk.....',
      '.khk..kssstsskssskssk.....',
      '.ktk..ksssssskssskssk.....',
      '.kstk.kssssskkssskssk.....',
      '..kstkkkkkkkksskhkkhk.....',
      '...kkssssssskkkwwkkwwk....',
      '.....kkkkkkkkkkkkkkkkk....'
    ]);
    layer('scarf', 'マフラー');
    sprite(7,23,[
      '...kmmmmmmrrrrrrk',
      '..krggrrrrrrrgggk',
      '.krrrmmrrrrrrmmk.',
      'krrmk..kkkkkk....',
      'krgk.............',
      'krrk.............',
      'kggk.............',
      'kmk..............'
    ]);
  });
}

export function bottle() {
  return design('bottle', 24, {
    k:'202741', p:'C47D51', q:'F6BC70', a:'79CEA9', b:'356E80',
    d:'2D486C', u:'ADECDD', w:'FFFFDE', t:'1D8381', y:'FFD661'
  }, ({ layer, sprite }) => {
    layer('glass', 'ガラス瓶');
    sprite(3,1,[
      '......kkkkkk......','......kqpppk......','.....kkkkkkkk.....',
      '....kwuuuuaabk....','.....kkkkkkkk.....','......ku..bk......',
      '......ku..bk......','.....ku....ak.....','....ku......ak....',
      '...ku........ak...','..ku..........ak..','.ku............ak.',
      '.ku............bk.','ku..............bk','ku..............bk',
      'ka..............bk','kb..............dk','.kb............dk.',
      '.kbb..........ddk.','..kbbb......dddk..','...kbbbbaaddddk...',
      '....kkkkkkkkkk....'
    ]);
    layer('liquid', '薬液');
    sprite(5,12,[
      '...uuuaaa..uu.','.uuuaaaauuuua.','aaaaaaataaaaaa',
      'aaaattttttaaaa','aattttttttttaa','tttttttttttttt',
      '.tttttttttttb.','.bbtttttttbbb.','..bbbbbbbbbb..'
    ]);
    layer('shine', '光');
    sprite(6,11,['..w....y....','.ww...ywy...','.w.....y....','w.........u.',
      'w....u......','.....w......','..u.........']);
    sprite(1,5,['..y..','..w..','ywwwy','..w..','..y..']);
    sprite(18,3,['.y.','ywy','.y.']);
  });
}

// The public comparison page and its "edit this version" link use the same
// three fixed swatches and starting cells. URL parameters never contain commands.
const patches = new Map([
  ['neck', [15, 24, '#F0693FFF']],
  ['tip', [10, 24, '#F0693FFF']],
  ['stripe', [12, 24, '#FFB954FF']]
]);
const colors = new Map([['mint','#4DBB83FF'], ['sky','#82AFCCFF'], ['pink','#F49CA6FF']]);
export function scarfCommand(params) {
  const patch = patches.get(params.get('patch')), color = colors.get(params.get('color'));
  if (!patch || !color) return null;
  const [x, y, from] = patch;
  if (params.get('method') === 'fill') return { type:'fill.bucket', layerId:'scarf', x, y, color };
  if (params.get('method') === 'replace') return { type:'color.replace', layerId:'scarf', from, to:color };
  return null;
}
