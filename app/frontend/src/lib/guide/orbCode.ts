/** Generates a real WeChat mini-program custom component for the 智品精灵球. */

import { ORB_THEMES, type OrbConfig, type ShopInfo } from './api';

export function buildOrbComponentCode(orb: OrbConfig, shop: ShopInfo | null, sku: string): string {
  const theme = ORB_THEMES[orb.theme] ?? ORB_THEMES['blue-green'];
  const bubbles = JSON.stringify(orb.bubbles.map((item) => item.text), null, 2).replace(/\n/g, '\n    ');
  const side = orb.position === 'left' ? 'left' : 'right';
  return `/* ==========================================================
 * 智品导购大脑 · 精灵球小程序组件（${shop?.shop_name ?? '商家店铺'}）
 * 目录：components/zhipin-orb/
 * 使用：页面 json 中 "usingComponents": { "zhipin-orb": "/components/zhipin-orb/index" }
 *       页面 wxml 中 <zhipin-orb sku="${sku}" chat-page="/pages/guide-chat/index" bind:open="onOrbOpen" />
 * ========================================================== */

/* ---------- components/zhipin-orb/index.json ---------- */
{
  "component": true,
  "usingComponents": {}
}

/* ---------- components/zhipin-orb/index.wxml ---------- */
<view class="zp-wrap" style="${side}: 16px; bottom: {{bottom}}px;">
  <view wx:if="{{showBubble}}" class="zp-bubble zp-bubble--${side}" bindtap="onOpen">
    <text class="zp-bubble__text">{{bubbleText}}</text>
    <text class="zp-bubble__close" catchtap="onClose">×</text>
  </view>
  <view class="zp-orb" style="width: {{size}}px; height: {{size}}px;" bindtap="onOpen" aria-role="button" aria-label="{{name}}">
    <text class="zp-orb__core">智</text>
  </view>
</view>

/* ---------- components/zhipin-orb/index.wxss ---------- */
.zp-wrap { position: fixed; z-index: 999; display: flex; flex-direction: column; align-items: ${side === 'right' ? 'flex-end' : 'flex-start'}; }
.zp-orb { border-radius: 50%; display: flex; align-items: center; justify-content: center;
  background: linear-gradient(135deg, ${theme.from}, ${theme.to});
  box-shadow: 0 8px 20px rgba(37, 99, 235, 0.35); animation: zp-glow 2.4s ease-in-out infinite; }
.zp-orb__core { color: #fff; font-size: 18px; font-weight: 600; }
.zp-bubble { position: relative; max-width: 220px; margin-bottom: 10px; padding: 10px 26px 10px 12px; border-radius: 14px;
  background: #fff; color: #111827; font-size: 13px; line-height: 1.5; box-shadow: 0 6px 20px rgba(16, 24, 40, 0.12); }
.zp-bubble__close { position: absolute; top: 4px; right: 8px; color: #9ca3af; font-size: 14px; }
@keyframes zp-glow {
  0%, 100% { box-shadow: 0 0 0 0 rgba(16, 185, 129, 0.35), 0 8px 20px rgba(37, 99, 235, 0.35); }
  50% { box-shadow: 0 0 0 10px rgba(16, 185, 129, 0), 0 8px 26px rgba(37, 99, 235, 0.5); }
}

/* ---------- components/zhipin-orb/index.js ---------- */
Component({
  properties: {
    sku: { type: String, value: '${sku}' },
    chatPage: { type: String, value: '/pages/guide-chat/index' }
  },
  data: {
    name: '${orb.name}',
    size: ${orb.size},
    bottom: ${orb.bottom},
    bubbles: ${bubbles},
    bubbleText: '',
    showBubble: false
  },
  lifetimes: {
    attached() {
      if (!${orb.auto_popup} || !this.data.bubbles.length) return;
      this._index = 0;
      this._timer = setTimeout(() => {
        this.setData({ showBubble: true, bubbleText: this.data.bubbles[0] });
        this._rotate = setInterval(() => {
          this._index = (this._index + 1) % this.data.bubbles.length;
          this.setData({ bubbleText: this.data.bubbles[this._index] });
        }, 8000);
      }, ${orb.delay_seconds * 1000});
    },
    detached() {
      clearTimeout(this._timer);
      clearInterval(this._rotate);
    }
  },
  methods: {
    onOpen() {
      const sku = this.properties.sku;
      this.triggerEvent('open', { sku });
      wx.navigateTo({ url: this.properties.chatPage + '?sku=' + encodeURIComponent(sku) });
    },
    onClose() {
      clearInterval(this._rotate);
      this.setData({ showBubble: false });
    }
  }
});
`;
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  }
}
