export const tokenArtUrl = '/static/token-illustrations.jpg';
const tiles = {
  'Армия':[0,0], 'Флот':[1,0], 'Синоби':[2,0],
  'Благословение':[0,1], 'Дипломатия':[1,1], 'Погром':[2,1],
  'Блеф':[0,2], 'Контроль':[1,2], 'Рубашка':[2,2],
};

export function tokenTile(unit) {
  return tiles[unit] || tiles['Рубашка'];
}

export function tokenFace(token) {
  const [col,row] = tokenTile(token.unit);
  const art = document.createElement('span');
  art.className = 'token-art';
  art.style.backgroundPosition = `${col*50}% ${row*50}%`;
  art.setAttribute('aria-hidden','true');
  if (!token.power) return [art];
  const strength = document.createElement('span');
  strength.className = 'token-strength';
  strength.setAttribute('aria-hidden','true');
  strength.textContent = token.power;
  return [art,strength];
}
