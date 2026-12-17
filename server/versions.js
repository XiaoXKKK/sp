import { DIFFICULTIES } from '../shared/constants.js';
import { DEFAULT_VERSION, versionById } from '../shared/versions.js';
import { getData } from './data.js';

/** @typedef {{ id: string, type: string, difficulty: string, name: string, code: string, sortId: number }} ModeInfo */

/**
 * The compact mode list of a config.json (the room modes the lobby offers; never the LOCAL tutorial), sortId order.
 * @param {any} config
 * @returns {ModeInfo[]}
 */
function modeInfoOf(config) {
  const modes = config?.modes && typeof config.modes === 'object' ? config.modes : {};
  return Object.entries(modes)
    .filter(([, m]) => m && (m.type === 'SINGLE' || m.type === 'MULTI'))
    .map(([id, m]) => ({ id, type: m.type, difficulty: m.difficulty, name: m.name, code: m.code ?? '', sortId: Number.isFinite(m.sortId) ? m.sortId : 0 }))
    .sort((a, b) => a.sortId - b.sortId || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

// 大厅、房间和模拟器共用同一份规程数据。
export function createVersionSets({ vanilla, defaultData = null }) {
  const ids = Object.freeze([DEFAULT_VERSION]);
  const isEnabled = id => id === DEFAULT_VERSION;
  const data = id => isEnabled(id) ? defaultData || getData() : null;
  const content = Object.freeze({ cs: vanilla.cs, vanilla: true, plugins: Object.freeze([]) });
  const modesOf = (id, roomMode) => {
    if (!versionById(id)?.roomModes.includes(roomMode)) return [];
    const type = roomMode === 'solo' ? 'SINGLE' : 'MULTI';
    return modeInfoOf(data(id).config).filter(m => m.type === type);
  };
  return {
    ids, defaultId: DEFAULT_VERSION, nonDefault: Object.freeze([]),
    isEnabled, available: isEnabled, entry: versionById,
    csOf: id => isEnabled(id) ? vanilla.cs : null,
    idOfCs: cs => cs === vanilla.cs ? DEFAULT_VERSION : null,
    content: id => isEnabled(id) ? content : null,
    data, dataOfCs: cs => cs === vanilla.cs ? data(DEFAULT_VERSION) : null,
    modesOf,
    laddered: (id, roomMode) => isEnabled(id) && roomMode === 'solo',
    offered(id, roomMode) {
      const modes = modesOf(id, roomMode);
      return DIFFICULTIES.filter(d => modes.some(m => m.difficulty === d));
    },
    welcome: () => null,
    stats: () => ({ enabled: [...ids], default: DEFAULT_VERSION, loaded: 0 }),
    servedDirs: () => [],
    file: () => null, get: () => null, dataBytes: () => null,
  };
}
