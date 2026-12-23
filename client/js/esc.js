// กันชื่อผู้เล่น/ข้อความจากคนอื่นกลายเป็น HTML
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
