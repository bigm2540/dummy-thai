// ตรรกะล้วนของแผ่นเพื่อนหลุดและการโอนเจ้าของห้อง (ไม่แตะ DOM — เทสได้)

// คนที่เจ้าของห้องต้องตัดสินใจ · asked = id ที่เคยขึ้นแผ่นไปแล้ว (กดรอต่อ/ปิดแล้วไม่เด้งซ้ำ)
export function goneState(view, asked) {
  const list = view?.status === 'PLAYING' && view.you === view.hostId
    ? view.players.filter((p) => p.overdue && !p.connected) : [];
  return {
    names: list.map((p) => p.name),
    ids: new Set(list.map((p) => p.id)),
    fresh: list.some((p) => !asked.has(p.id)),
  };
}

// ข้อความเมื่อสิทธิ์เจ้าของห้องเปลี่ยนกลางแมตช์หรือหน้าคิดเงิน · mark = ค่าที่จำไว้จากครั้งก่อน
export function hostNotice(mark, view) {
  const key = `${view.code}:${view.you}:`;
  const next = key + view.hostId;
  if (view.status === 'WAITING' || !mark.startsWith(key) || mark === next) return { mark: next, text: '' };
  const name = view.players.find((p) => p.id === view.hostId)?.name;
  return { mark: next, text: view.hostId === view.you ? 'คุณเป็นเจ้าของห้องแทนแล้ว' : `${name} เป็นเจ้าของห้องแทนแล้ว` };
}
