// Yetki kuralları (firestore.rules dosyasının sunucu karşılığı). Varsayılan: her şey yasak.
export const COLLECTIONS = ['admins', 'staff', 'presence', 'pushTokens', 'users', 'drinks', 'qrcodes', 'settings', 'counters', 'calls', 'callLog', 'stockAlerts', 'orders'];

const str = (v, max, min = 0) => typeof v === 'string' && v.length >= min && v.length <= max;
const optStr = (d, k, max) => !(k in d) || str(d[k], max);
const only = (d, keys) => Object.keys(d).every((k) => keys.includes(k));
const all = (d, keys) => keys.every((k) => k in d);
const isNow = (v, ctx) => !!v && v.__ts === ctx.now;
const changed = (a, b) => [...new Set([...Object.keys(a || {}), ...Object.keys(b || {})])]
  .filter((k) => JSON.stringify(a?.[k]) !== JSON.stringify(b?.[k]));
const onlyChanged = (a, b, keys) => changed(a, b).every((k) => keys.includes(k));

// ctx: { uid, now, get(col,id) (işlem öncesi), after(col,id) (işlem sonrası) }
export async function isAdmin(ctx) { return !!(await ctx.get('admins', ctx.uid)); }
export async function isStaff(ctx) { return (await ctx.get('staff', ctx.uid))?.active === true; }

export async function canRead(ctx, col, id, data) {
  const admin = () => isAdmin(ctx);
  const crew = async () => (await isAdmin(ctx)) || (await isStaff(ctx));
  switch (col) {
    case 'users': case 'drinks': case 'qrcodes': case 'settings': case 'counters': return true;
    case 'admins': return id === ctx.uid;
    case 'staff': return id === ctx.uid || admin();
    case 'presence': case 'pushTokens': return admin();
    case 'calls': return id === ctx.uid || crew();
    case 'callLog': return crew();
    case 'stockAlerts': return data?.ownerUid === ctx.uid || admin();
    case 'orders': return data?.ownerUid === ctx.uid || crew();
    default: return false;
  }
}

const validCall = (ctx, d) => only(d, ['ownerUid', 'name', 'customerType', 'qrName', 'message', 'status', 'createdAt', 'logId'])
  && all(d, ['ownerUid', 'name', 'customerType', 'status', 'createdAt'])
  && d.ownerUid === ctx.uid && d.status === 'open' && isNow(d.createdAt, ctx) && d.customerType === 'user'
  && str(d.name, 60, 1) && optStr(d, 'qrName', 60) && optStr(d, 'message', 100) && optStr(d, 'logId', 100);

// before: eski belge (yoksa null), after: yeni belge (silmede null)
export async function canWrite(ctx, col, id, before, after) {
  const admin = await isAdmin(ctx);
  const staff = await isStaff(ctx);
  const create = !before && !!after, update = !!before && !!after, del = !after;
  const d = after;
  switch (col) {
    case 'admins': return false;
    case 'staff': case 'users': case 'drinks': case 'qrcodes': case 'settings': return admin;
    case 'presence':
      if (del) return admin || id === ctx.uid;
      return staff && id === ctx.uid && only(d, ['name', 'visible', 'lastSeen']) && str(d.name, 60)
        && typeof d.visible === 'boolean' && isNow(d.lastSeen, ctx);
    case 'pushTokens':
      if (del) return admin || before?.uid === ctx.uid;
      // Başka hesabın cihaz kaydı yalnızca aynı cihaz aboneliğiyle devralınabilir (kimlik = aboneliğin özeti).
      return (admin || staff) && only(d, ['uid', 'role', 'name', 'ua', 'updatedAt', 'sub']) && d.uid === ctx.uid
        && ['admin', 'staff'].includes(d.role) && str(d.name, 60) && str(d.ua, 120) && isNow(d.updatedAt, ctx) && str(d.sub, 2000, 1);
    case 'counters':
      if (del) return admin;
      if (!only(d, ['n'])) return false;
      return create ? d.n === 1 : d.n === before.n + 1;
    case 'calls': {
      if (del) return admin;
      if (create) return id === ctx.uid && validCall(ctx, d);
      const age = ctx.now - (before.createdAt?.__ts ?? 0);
      if (id === ctx.uid && validCall(ctx, d) && ((['done', 'cancelled'].includes(before.status) && age > 30_000) || age > 300_000)) return true;
      if (id === ctx.uid && before.status === 'open' && d.status === 'cancelled' && onlyChanged(before, d, ['status'])) return true;
      return (admin || staff) && d.status === 'done' && onlyChanged(before, d, ['status', 'handledAt', 'handledBy']);
    }
    case 'callLog':
      if (del) return admin;
      if (create) {
        return only(d, ['ownerUid', 'name', 'customerType', 'qrName', 'message', 'dayKey', 'status', 'createdAt'])
          && all(d, ['ownerUid', 'name', 'customerType', 'dayKey', 'status', 'createdAt'])
          && d.ownerUid === ctx.uid && d.status === 'open' && isNow(d.createdAt, ctx) && d.customerType === 'user'
          && str(d.name, 60, 1) && str(d.dayKey, 10, 10) && optStr(d, 'qrName', 60) && optStr(d, 'message', 100)
          && (await ctx.after('calls', ctx.uid))?.logId === id;
      }
      if (before.status !== 'open') return false;
      if ((admin || staff) && d.status === 'done' && onlyChanged(before, d, ['status', 'handledAt', 'handledBy'])) return true;
      return before.ownerUid === ctx.uid && d.status === 'cancelled' && onlyChanged(before, d, ['status']);
    case 'stockAlerts':
      if (del) return admin || before?.ownerUid === ctx.uid;
      if (update && admin) return true;
      return only(d, ['ownerUid', 'drinkId', 'drinkName', 'name', 'phone', 'status', 'createdAt'])
        && d.ownerUid === ctx.uid && id === `${ctx.uid}_${d.drinkId}` && d.status === 'waiting' && isNow(d.createdAt, ctx)
        && str(d.drinkName, 60) && str(d.name, 60, 1) && typeof d.phone === 'string' && /^[0-9]{10,13}$/.test(d.phone);
    case 'orders': {
      if (del) return admin;
      if (create) {
        if ((await ctx.get('settings', 'app'))?.orderingOpen === false) return false;
        return only(d, ['number', 'dayKey', 'customerType', 'userId', 'name', 'qrId', 'qrName', 'ownerUid', 'items', 'note', 'status', 'createdAt', 'times'])
          && all(d, ['number', 'dayKey', 'customerType', 'name', 'ownerUid', 'items', 'status', 'createdAt'])
          && d.ownerUid === ctx.uid && d.status === 'new' && isNow(d.createdAt, ctx)
          && Number.isInteger(d.number) && d.number > 0 && str(d.dayKey, 10, 10) && ['user', 'guest'].includes(d.customerType)
          && str(d.name, 60, 1) && Array.isArray(d.items) && d.items.length > 0 && d.items.length <= 30
          && optStr(d, 'note', 300) && (!('times' in d) || Object.keys(d.times).length === 0);
      }
      if (admin) return true;
      if (staff && ['new', 'preparing', 'ready', 'delivered', 'cancelled'].includes(d.status) && onlyChanged(before, d, ['status', 'times'])) return true;
      return before.ownerUid === ctx.uid && before.status === 'new' && d.status === 'cancelled' && onlyChanged(before, d, ['status', 'times']);
    }
    default: return false;
  }
}
