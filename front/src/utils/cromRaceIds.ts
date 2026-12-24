/** Crom Bas Normal (not Crom Bas Abyss) boss and mechanic IDs, sourced from
 * Midir's bundled races.json and the 1790845007475 session. */
export const CROM_IRUSAN = 193364;
export const CROM_GLAS = 193359; // Giga Glas Ghaibhleann
export const CROM_COMPLETED_GLAS = 193358; // Completed Glas Ghaibhleann (basic difficulty)
export const CROM_GLAS_VARIANTS = new Set([CROM_GLAS, CROM_COMPLETED_GLAS]);
export const CROM_GLAS_NAMES: Record<number,string> = {
  [CROM_GLAS]:'Giga Glas Ghaibhleann',
  [CROM_COMPLETED_GLAS]:'Completed Glas Ghaibhleann',
};
export const CROM_COLORED_DISCIPLES: Record<string,readonly number[]> = {
  Red: [193438,193442], Blue: [193439,193443],
  White: [193440,193444], Yellow: [193441,193445],
};
export const CROM_MERCH = 193355;
export const CROM_DISCIPLE_RACES = new Set([
  193356, 193365, 193366, 193398, 193412, 193424, 193425, 193426,
  193438, 193439, 193440, 193441, 193442, 193443, 193444, 193445,
  193806, 193807, 193808, 193816,
]);
export const CROM_MINOR_RACES = new Set([
  191684, 193350, 193351, 193352, 193353, 193354, 193419, 193420,
  193422, 193423, 193437,
]);
