const svg = 'http://www.w3.org/2000/svg';

// Original pictograms designed for the new board.
export const emblems = {
  unicorn:'M-24 16Q-15-2-9-5L-9-17-1-11 20-29 12-10 23 0 24 11 15 16 4 9-4 18-3 24Z',
  dragon:'M-23 13Q-32-3-19-14Q-9-24 3-16L13-24 13-16 24-19 20-9 29-5 17 2 8-2Q-4-10-10 0Q-16 10-2 14Q10 19 18 7Q22 21 9 25Q-12 30-23 13Z',
  phoenix:'M0 22Q-3 8-12 5Q-25 1-27-23Q-18-13-9-11L-11-20Q-2-14 0-5Q3-16 10-19L17-17 11-13 9-8Q18-11 28-23Q28-1 13 5Q4 10 0 22Z',
  crab:'M-11-2-19-8Q-29-7-28-20L-22-15-19-24Q-10-20-15-10L-7-4H7L15-10Q10-20 19-24L22-15 28-20Q29-7 19-8L11-2 18 1 27 3 28 8 19 6 16 8 26 15 24 19 14 12 9 17H-9L-14 12-24 19-26 15-16 8-19 6-28 8-27 3-18 1Z',
  lion:'M-25-7-17-11-17-22-7-18 0-25 8-18 18-22 18-11 25-7 20 1 25 8 15 11 13 21 4 17 0 24-5 17-13 21-15 11-25 8-20 1Z M0-12-10-6-8 7 0 14 8 7 10-6Z',
  crane:'M-28-13Q-12-15 5-2Q14-1 13-12Q13-21 19-21L29-17 20-15Q20 5 9 9L-2 22-6 22 0 8Q-17 7-24-2L-12 0Z',
  scorpion:'M-8 14Q-18 4-21 11L-27 8-22 0-14 1-8 6Q-5-3 8-1Q24 1 22-12Q20-22 8-15L8-10 0-15 4-23 11-20Q27-29 30-12Q34 7 12 10L13 16 21 20 18 25 5 18-4 23-10 21Z',
};

export function element(parent, tag, attributes={}) {
  const node = document.createElementNS(svg,tag);
  for (const [name,value] of Object.entries(attributes)) node.setAttribute(name,value);
  parent.append(node);
  return node;
}

function drawHonor(parent, [x,y], honor) {
  const badge = element(parent,'g',{transform:`translate(${x} ${y})`,class:'map-honor'});
  element(badge,'path',{
    d:'M0-23 7.3-10 23-7 12.1 4.7 14.2 20 0 13-14.2 20-12.1 4.7-23-7-7.3-10Z',
    fill:'#f8d477',stroke:'#472f1c','stroke-width':2.5,'stroke-linejoin':'round',
  });
  element(badge,'text',{
    y:6,'text-anchor':'middle','font-family':'Arial, sans-serif','font-weight':700,
    'font-size':honor < 10 ? 17 : 13,fill:'#362415',
  }).textContent=honor;
}

export function playerInitial(name) {
  return Array.from(name?.trim() || '')[0]?.toLocaleUpperCase('ru') || '?';
}

export function provinceBadgeBounds(point) {
  const [x,y] = point.badgePosition || [point.x,point.y];
  return {x:x-44,y:y-54,width:88,height:100,rx:14};
}

export function drawProvinceBadge(parent, point, province, owner, region, color) {
  const [x,y] = point.badgePosition || [point.x,point.y];
  const badge = element(parent,'g',{
    transform:`translate(${x} ${y})`,class:'province-badge','data-province':point.id,
    'font-family':'Arial, sans-serif','font-weight':700,'text-anchor':'middle',fill:'#33261e',
  });
  const rim = {stroke:color,'stroke-width':3,fill:'#fff1d2'};
  const avatar = element(badge,'g',{transform:'translate(-22 1)',class:'province-avatar'});
  const seal = element(badge,'g',{transform:'translate(22 1)',class:'province-seal'});
  for (const circle of [avatar,seal]) {
    element(circle,'circle',{r:20,fill:'#372a23'});
    element(circle,'circle',{r:17.5,...rim});
  }
  if (owner || province.special==='Пепел') {
    element(avatar,'text',{y:6,'font-size':19}).textContent=
      province.special==='Пепел' ? '×' : playerInitial(owner.name);
  } else {
    element(avatar,'circle',{cy:-4,r:4.5,fill:'#8b7764'});
    element(avatar,'path',{d:'M-9 10V8a9 7 0 0 1 18 0v2Z',fill:'#8b7764'});
  }
  if (emblems[region]) {
    element(seal,'path',{d:emblems[region],transform:'scale(.48)',fill:color,
      stroke:'#473426','stroke-width':1.8,'fill-rule':'evenodd'});
  } else {
    element(seal,'path',{d:'M-5 0H5',stroke:'#8b7764','stroke-width':2.5,'stroke-linecap':'round'});
  }

  const defense = element(badge,'g',{transform:'translate(0 32)',class:'province-defense'});
  element(defense,'rect',{x:-26,y:-13,width:52,height:26,rx:8,fill:'#372a23'});
  element(defense,'rect',{x:-24,y:-11,width:48,height:22,rx:6,...rim});
  element(defense,'path',{d:'M-17-6-10-8-3-6V0Q-4 5-10 8-16 5-17 0Z',
    fill:'#ead29d',stroke:'#473426','stroke-width':1.5});
  element(defense,'text',{x:8,y:6,'font-size':17}).textContent=province.defense;
  drawHonor(badge,[0,-29],province.honor);

  if (province.capital) {
    element(badge,'path',{d:'M-10-4-5-1 0-7 5-1 10-4 8 6H-8Z',
      transform:'translate(28 -19)',class:'province-capital',fill:'#f8d477',stroke:'#472f1c',
      'stroke-width':2,'stroke-linejoin':'round'});
  }
  const marker = {
    'Мир':'☮', 'Гавань':'⚓', 'Святилище':'◇', 'Поле битвы':'⚔',
  }[province.special];
  if (marker) {
    element(avatar,'circle',{cx:-12,cy:13,r:8,fill:'#fcf1d6',stroke:'#473426','stroke-width':1.5});
    element(avatar,'text',{x:-12,y:17,'font-size':12}).textContent=marker;
  }
}
