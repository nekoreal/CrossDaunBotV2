import {cardSlots, coastSlots, landBorders, provinces, regions} from './map-data.mjs';

const svg = 'http://www.w3.org/2000/svg';
const select = document.querySelector('#province');
const markers = document.querySelector('#markers');
const honorLabels = document.querySelector('#honor-labels');
const nodes = new Map();
const mode = document.querySelector('#slot-kind');
const targets = document.querySelector('#attack-target');
const drawing = document.querySelector('#placement-drawing');
const status = document.querySelector('#placement-status');

// Original pictograms designed for the new board.
const emblems = {
  unicorn:'M-24 16Q-15-2-9-5L-9-17-1-11 20-29 12-10 23 0 24 11 15 16 4 9-4 18-3 24Z',
  dragon:'M-23 13Q-32-3-19-14Q-9-24 3-16L13-24 13-16 24-19 20-9 29-5 17 2 8-2Q-4-10-10 0Q-16 10-2 14Q10 19 18 7Q22 21 9 25Q-12 30-23 13Z',
  phoenix:'M0 22Q-3 8-12 5Q-25 1-27-23Q-18-13-9-11L-11-20Q-2-14 0-5Q3-16 10-19L17-17 11-13 9-8Q18-11 28-23Q28-1 13 5Q4 10 0 22Z',
  crab:'M-11-2-19-8Q-29-7-28-20L-22-15-19-24Q-10-20-15-10L-7-4H7L15-10Q10-20 19-24L22-15 28-20Q29-7 19-8L11-2 18 1 27 3 28 8 19 6 16 8 26 15 24 19 14 12 9 17H-9L-14 12-24 19-26 15-16 8-19 6-28 8-27 3-18 1Z',
  lion:'M-25-7-17-11-17-22-7-18 0-25 8-18 18-22 18-11 25-7 20 1 25 8 15 11 13 21 4 17 0 24-5 17-13 21-15 11-25 8-20 1Z M0-12-10-6-8 7 0 14 8 7 10-6Z',
  crane:'M-28-13Q-12-15 5-2Q14-1 13-12Q13-21 19-21L29-17 20-15Q20 5 9 9L-2 22-6 22 0 8Q-17 7-24-2L-12 0Z',
  scorpion:'M-8 14Q-18 4-21 11L-27 8-22 0-14 1-8 6Q-5-3 8-1Q24 1 22-12Q20-22 8-15L8-10 0-15 4-23 11-20Q27-29 30-12Q34 7 12 10L13 16 21 20 18 25 5 18-4 23-10 21Z',
};

function element(parent, tag, attributes={}) {
  const node = document.createElementNS(svg,tag);
  for (const [name,value] of Object.entries(attributes)) node.setAttribute(name,value);
  parent.append(node);
  return node;
}

function insignia(parent, region, radius) {
  const [,color] = regions[region];
  element(parent,'circle',{r:radius,fill:'#e8d2a7',stroke:'#42352c','stroke-width':3});
  element(parent,'circle',{r:radius-5,fill:'none',stroke:color,'stroke-width':2});
  const scale = radius/44;
  element(parent,'path',{d:emblems[region],fill:color,stroke:'#412d26','stroke-width':1,
    'fill-rule':'evenodd',transform:`scale(${scale})`});
}

function drawHonor({stars,starPosition:[x,y]}) {
  if (!stars) return;
  const badge = element(honorLabels,'g',{transform:`translate(${x} ${y})`});
  for (let index=0; index<stars; index++) {
    const offset = (index-(stars-1)/2)*23;
    element(badge,'use',{href:'#honor-star',x:offset,class:'honor-star'});
  }
}

function neighbors(id) {
  return landBorders.flatMap(([a,b,x,y]) => a === id ? [[b,x,y]] : b === id ? [[a,x,y]] : []);
}

function updateTargets(preferred) {
  const choices = mode.value === 'land' ? neighbors(Number(select.value)) : [];
  document.querySelector('#land-options').hidden = !choices.length;
  targets.replaceChildren(...choices.map(([id]) => new Option(provinces[id-1].name,String(id))));
  if (choices.some(([id])=>id===preferred)) targets.value=String(preferred);
  drawPlacement();
}

function drawPlacement() {
  drawing.replaceChildren();
  status.textContent = '';
  if (mode.value === 'inspect') return;
  const source = provinces[Number(select.value)-1];
  if (mode.value === 'center') {
    element(drawing,'circle',{cx:source.x,cy:source.y,r:22,class:'placement-ghost'});
    status.textContent = 'Центр провинции · '+source.name;
    return;
  }
  const land = mode.value === 'land';
  const slot = land ? neighbors(source.id).find(([id])=>id===Number(targets.value))
    : coastSlots.find(([id])=>id===source.id);
  if (!slot) {
    status.textContent = land ? 'Нет отмеченной сухопутной границы.' : 'Выберите прибрежную провинцию.';
    return;
  }
  const [id,x,y] = slot;
  const target = provinces[id-1];
  const origin = land ? source : {x,y};
  const angle = Math.atan2(target.y-origin.y,target.x-origin.x)*180/Math.PI;
  element(drawing,'circle',{cx:target.x,cy:target.y,r:target.capital?53:37,class:'target-ring'});
  const arrow = element(drawing,'g',{transform:`translate(${x} ${y}) rotate(${angle})`});
  const path = 'M-36 0H50 M33-16L50 0 33 16';
  element(arrow,'path',{d:path,class:'route-under'});
  element(arrow,'path',{d:path,class:'route-light'});
  element(arrow,'circle',{r:16,class:'placement-ghost'});
  status.textContent = (land ? source.name : 'Море')+' → '+target.name;
}

function choose(id, preferred) {
  const province = provinces[id-1];
  select.value = String(id);
  for (const [key,node] of nodes) node.setAttribute('aria-pressed',String(key===id));
  document.querySelector('#name').textContent = province.name;
  document.querySelector('#details').textContent = [
    province.clan ? 'Клан · '+province.clan : 'Нейтральная территория',
    province.coastal ? 'Прибрежная провинция' : 'Внутренняя провинция',
    'Звёзды · '+province.stars,
    province.capital ? 'Защита столицы · +2' : null,
  ].filter(Boolean).join('\n');
  updateTargets(preferred);
}

function pickMarker(id) {
  if (mode.value === 'land' && neighbors(Number(select.value)).some(([target])=>target===id)) {
    targets.value=String(id);
    drawPlacement();
  } else {
    choose(id);
  }
}

for (const province of provinces) {
  drawHonor(province);
  const {id,name,capital,x,y} = province;
  const marker = element(markers,'g',{transform:`translate(${x} ${y})`,
    class:'marker',role:'button',tabindex:0,'aria-label':name});
  element(marker,'circle',{r:capital?53:35,class:'marker-hit'});
  marker.onclick=()=>pickMarker(id);
  marker.onkeydown=event=>{
    if (event.key==='Enter'||event.key===' ') {
      event.preventDefault();
      pickMarker(id);
    }
  };
  nodes.set(id,marker);
  select.add(new Option(name,String(id)));
}

for (const [side,regionIds] of Object.entries(cardSlots)) {
  for (const region of regionIds) {
    const [name,color]=regions[region];
    const tile=document.createElement('li');
    tile.className='slot';
    tile.style.setProperty('--region',color);
    const mark=document.createElement('span');
    mark.className='slot-symbol';
    mark.setAttribute('aria-hidden','true');
    if (emblems[region]) {
      const badge=element(mark,'svg',{viewBox:'-49 -49 98 98'});
      insignia(badge,region,44);
    } else {
      mark.textContent=({desertNorth:'↑',desertSouth:'↓',mainland:'◆',island:'≈'})[region];
    }
    const label=document.createElement('span');
    label.className='slot-back';
    label.textContent=name;
    tile.append(mark,label);
    document.querySelector(`#${side}-slots`).append(tile);
  }
}
select.onchange=()=>choose(Number(select.value));
mode.onchange=()=>updateTargets();
targets.onchange=drawPlacement;
document.querySelector('#reverse').onclick=()=>choose(Number(targets.value),Number(select.value));
choose(1);
