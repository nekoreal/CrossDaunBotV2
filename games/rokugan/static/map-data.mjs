const response = await fetch(new URL('./board.json', import.meta.url));
if (!response.ok) throw new Error('Не удалось загрузить карту.');
export const {provinces, regions, cardSlots, landBorders, coastSlots} = await response.json();
