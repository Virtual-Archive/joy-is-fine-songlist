// Deployment configuration for the song-list editor.
// Cloudflare Worker base URL. Local development: "http://127.0.0.1:8787"
window.SONGLIST_EDITOR_CONFIG = {
  workerUrl: "https://joy-songlist-editor.virtual-archive.workers.dev",

  // 主播信息与跳转按钮（可选）。
  //
  // 方式一（推荐，自动获取）：填 mid 为 B 站 UID，即个人空间链接里的数字，
  // 例如 https://space.bilibili.com/16811583 里的 "16811583"。
  // 页面会通过 Worker 自动获取头像、昵称和直播间链接。
  //
  // 方式二（手动）：若自动获取不可用，把 mid 留空并取消注释下面的手动字段。
  streamer: {
    mid: "3747565552011910",
    // 下面的手动字段仅用于本地预览；Worker 部署后会自动获取并覆盖。
    name: "乔伊乔伊不好",
    avatarUrl: "https://i1.hdslb.com/bfs/face/8ed4f925c9cdf4da9295b751b3aa50c1276b3eee.jpg",
    liveUrl: "https://live.bilibili.com/1913915894",
    spaceUrl: "https://space.bilibili.com/3747565552011910",
  },
};
