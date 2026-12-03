// Fixed public platform domains. No arbitrary client-supplied site clauses.
export const platformDomains=Object.freeze({
  "youtube": [
    "youtube.com",
    "youtu.be"
  ],
  "tiktok": [
    "tiktok.com"
  ],
  "instagram": [
    "instagram.com"
  ],
  "facebook": [
    "facebook.com",
    "fb.watch"
  ],
  "pinterest": [
    "pinterest.com",
    "pin.it"
  ],
  "x": [
    "x.com",
    "twitter.com",
    "t.co"
  ],
  "reddit": [
    "reddit.com",
    "redd.it"
  ],
  "bluesky-search": [
    "bsky.app",
    "bsky.social"
  ],
  "xiaohongshu": [
    "xiaohongshu.com",
    "xhslink.com"
  ],
  "douyin": [
    "douyin.com",
    "iesdouyin.com"
  ],
  "bilibili": [
    "bilibili.com",
    "b23.tv"
  ],
  "weibo": [
    "weibo.com",
    "weibo.cn"
  ],
  "threads": [
    "threads.net",
    "threads.com"
  ],
  "linkedin": [
    "linkedin.com"
  ],
  "pexels": [
    "pexels.com"
  ],
  "pixabay": [
    "pixabay.com"
  ],
  "kuaishou": [
    "kuaishou.com"
  ],
  "wechat": [
    "mp.weixin.qq.com"
  ],
  "wechat-channels": [
    "channels.weixin.qq.com",
    "weixin.qq.com"
  ],
  "zhihu": [
    "zhihu.com"
  ],
  "douban": [
    "douban.com"
  ],
  "tieba": [
    "tieba.baidu.com"
  ],
  "toutiao": [
    "toutiao.com"
  ],
  "xigua": [
    "ixigua.com"
  ],
  "haokan": [
    "haokan.baidu.com"
  ],
  "lofter": [
    "lofter.com"
  ],
  "zcool": [
    "zcool.com.cn"
  ],
  "huaban": [
    "huaban.com"
  ],
  "snapchat": [
    "snapchat.com"
  ],
  "telegram": [
    "t.me",
    "telegram.me"
  ],
  "discord": [
    "discord.com",
    "discord.gg"
  ],
  "whatsapp": [
    "whatsapp.com"
  ],
  "line": [
    "line.me"
  ],
  "mastodon": [
    "mastodon.social"
  ],
  "tumblr": [
    "tumblr.com"
  ],
  "quora": [
    "quora.com"
  ],
  "medium": [
    "medium.com"
  ],
  "substack": [
    "substack.com"
  ],
  "vk": [
    "vk.com",
    "vkvideo.ru"
  ],
  "ok": [
    "ok.ru"
  ],
  "kwai": [
    "kwai.com"
  ],
  "vimeo": [
    "vimeo.com"
  ],
  "dailymotion": [
    "dailymotion.com"
  ],
  "twitch": [
    "twitch.tv"
  ],
  "rumble": [
    "rumble.com"
  ],
  "kick": [
    "kick.com"
  ],
  "naver-blog": [
    "blog.naver.com"
  ],
  "kakao": [
    "story.kakao.com"
  ],
  "mixi": [
    "mixi.jp",
    "mixi.social"
  ],
  "pixiv": [
    "pixiv.net"
  ],
  "nico": [
    "nicovideo.jp"
  ],
  "behance": [
    "behance.net"
  ],
  "dribbble": [
    "dribbble.com"
  ],
  "artstation": [
    "artstation.com"
  ],
  "deviantart": [
    "deviantart.com"
  ],
  "flickr": [
    "flickr.com"
  ],
  "unsplash": [
    "unsplash.com"
  ],
  "houzz": [
    "houzz.com"
  ],
  "xing": [
    "xing.com"
  ],
  "xingqiu": [
    "zsxq.com"
  ]
});
export function platformScope(id){return typeof id==='string'&&Object.hasOwn(platformDomains,id)?platformDomains[id]:null}
export function matchesPlatform(link,domains){try{const u=new URL(link);return /^https?:$/.test(u.protocol)&&!u.username&&!u.password&&domains.some(d=>u.hostname===d||u.hostname.endsWith('.'+d))}catch{return false}}
export function platformQuery(domains){return domains.length===1?'site:'+domains[0]:'('+domains.map(d=>'site:'+d).join(' OR ')+')'}

export function resolvePlatformScope(body={}){const single=body.platform??'all',requested=body.platforms;if(requested!==undefined){if(single!=='all'||!Array.isArray(requested)||requested.length<1||requested.length>5||requested.some(id=>!platformScope(id)))throw Error('Invalid platform scope');const ids=[...new Set(requested)].sort();return {ids,domains:[...new Set(ids.flatMap(platformScope))]}}if(single==='all')return {ids:[],domains:null};const domains=platformScope(single);if(!domains)throw Error('Invalid platform');return {ids:[single],domains}}
