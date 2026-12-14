import {element} from './board-symbols.mjs';
import {provinces} from './map-data.mjs';

// Coastline traced in the board's 1536 × 1024 coordinate system.
const islandCoast = 'M84 731 92 726 98 717 115 710 123 702 127 692 139 684 154 681 161 673 182 674 199 668 219 677 236 679 254 665 288 663 295 666 302 676 318 682 323 693 321 708 334 726 346 731 351 740 363 748 379 751 393 760 405 784 422 790 431 798 434 808 441 814 442 832 429 853 404 861 398 870 378 880 370 899 356 910 354 919 347 929 328 936 319 944 298 945 283 953 269 953 257 944 242 940 224 943 204 939 178 946 167 944 136 924 130 922 108 924 93 919 87 911 68 905 63 894 48 881 46 868 53 854 50 830 65 806 65 784 79 765 80 739Z';

export function drawMapTerrain(root, before=null) {
  const ground = element(root,'g',{'pointer-events':'none','aria-hidden':'true'});
  const defs = element(ground,'defs');
  const patchBlur = element(defs,'filter',{
    id:'terrain-capital-feather',filterUnits:'userSpaceOnUse',x:0,y:0,width:1536,height:1024,
  });
  element(patchBlur,'feGaussianBlur',{stdDeviation:3});
  const patchMask = element(defs,'mask',{
    id:'terrain-capital-patches',maskUnits:'userSpaceOnUse',x:0,y:0,width:1536,height:1024,
  });
  const patches = element(patchMask,'g',{fill:'#fff',filter:'url(#terrain-capital-feather)'});
  for (const {x,y,capital} of provinces) {
    if (!capital) continue;
    element(patches,'ellipse',{cx:x,cy:y,rx:56,ry:57});
    element(patches,'rect',{x:x-43,y:y+39,width:86,height:43,rx:12});
  }
  const clip = element(defs,'clipPath',{id:'terrain-island'});
  element(clip,'path',{d:islandCoast});

  const filter = element(defs,'filter',{
    id:'terrain-island-blue',filterUnits:'userSpaceOnUse',x:44,y:660,width:401,height:295,
    'color-interpolation-filters':'sRGB',
  });
  element(filter,'feColorMatrix',{type:'saturate',values:0});
  const transfer = element(filter,'feComponentTransfer');
  element(transfer,'feFuncR',{type:'table',tableValues:'.16 .28 .40 .59 .77 .99'});
  element(transfer,'feFuncG',{type:'table',tableValues:'.24 .41 .58 .73 .85 .95'});
  element(transfer,'feFuncB',{type:'table',tableValues:'.32 .51 .67 .82 .92 .86'});

  const reference = {href:'/static/map-terrain.png',width:1536,height:1024};
  element(ground,'image',reference);
  element(ground,'image',{...reference,href:'/static/map-game-terrain.png',mask:'url(#terrain-capital-patches)'});
  const island = element(ground,'g',{'clip-path':'url(#terrain-island)'});
  element(island,'image',{...reference,filter:'url(#terrain-island-blue)'});
  root.insertBefore(ground,before);
}
