const route = value => {
  try {
    const url = new URL(value);
    if (url.origin !== 'https://www.udemy.com' || url.username || url.password) return null;
    const match = /^\/course\/([a-z0-9]+(?:[-_][a-z0-9]+)*)\/learn\/lecture\/([1-9]\d*)\/?$/.exec(url.pathname);
    return match && {courseSlug: match[1], lectureId: match[2]};
  } catch { return null; }
};

export function createMessageHandler({store, runtimeId}) {
  return async (message, sender) => {
    const current = route(sender?.url);
    if (sender?.id !== runtimeId || message?.type !== 'SUBS_GET_LECTURE' || !current ||
        message.courseSlug !== current.courseSlug || message.lectureId !== current.lectureId) {
      return {status: 'error', courseInstalled: false, error: '無法讀取此課程的字幕。'};
    }
    try { return await store.getLecture(current); }
    catch { return {status: 'error', courseInstalled: false, error: '本機字幕庫讀取失敗，請開啟字幕管理檢查。'}; }
  };
}
