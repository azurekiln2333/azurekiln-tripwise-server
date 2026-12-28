/** 复制链接；浏览器不允许时改为选中输入框里的链接，返回要显示的提示。 */
export async function copyLink(value, field) {
  try {
    if (!navigator.clipboard || !window.isSecureContext) throw new Error('clipboard_unavailable');
    await navigator.clipboard.writeText(value);
    return '分享链接已复制';
  } catch (e) {
    const input = await field();
    if (input) {
      input.focus();
      input.select();
      input.setSelectionRange(0, value.length);
    }
    return '浏览器限制自动复制，已选中链接，请手动复制。';
  }
}
