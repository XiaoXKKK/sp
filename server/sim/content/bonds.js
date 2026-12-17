// 核心盟约与附加盟约分别注册战斗和整备阶段效果。
// 两个模块独立加载。注册时保留首个异常，交由 content/index.js 记录。
// 成员判定、变形同构体和调和的效果见 support/index.js。

async function load(path) {
  try {
    return await import(path);
  } catch (e) {
    console.error(`[content] failed to load ${path}: ${e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e}`);
    return {};
  }
}

const [core, addon, supportMeta] = await Promise.all([load('./bonds/core.js'), load('./bonds/addon.js'), load('./support/meta.js')]);
const PARTS = Object.freeze([['bonds/core', core], ['bonds/addon', addon]]);

function runAll(fnName, arg, pre = null) {
  let first = null;
  if (pre) { try { pre(arg); } catch (e) { first = first ?? e; } }
  for (const [name, mod] of PARTS) {
    if (typeof mod[fnName] !== 'function') continue;
    try { mod[fnName](arg); } catch (e) {
      if (!first) { first = e; try { e.message = `${name}.${fnName}: ${e.message}`; } catch { /* frozen */ } }
    }
  }
  if (first) throw first;
}

export function install(battle) { runAll('install', battle); }

export function registerMeta(registry) {
  runAll('registerMeta', registry, typeof supportMeta.registerSupportMeta === 'function' ? supportMeta.registerSupportMeta : null);
}
