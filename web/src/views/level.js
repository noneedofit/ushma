import { levelOf } from '../data/api'

// Alert level, but never calmer than the latest skin reading says.
export const tempLevel = (c) => (c == null ? 0 : c < 35 ? 3 : c < 36 ? 2 : c < 36.5 ? 1 : 0)
export const lastSkin = (readings = []) => readings.filter((r) => r.contact).at(-1)
export const visitOf = (id) => JSON.parse(localStorage[`ushma.notes.${id}`] || '{}').visitAt
export { levelOf }
