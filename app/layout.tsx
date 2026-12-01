import type { Metadata } from "next";
import "./globals.css";
import "./grim.css";
import "./refresh.css";

export const metadata: Metadata = {
  title: "地下百景｜地下100階を目指す探索RPG",
  description: "宝箱を探し、敵の予告を読んで切り抜ける。地下100階を目指す、スマートフォンで遊べる無料探索RPG。",
  icons: { icon: "/favicon.svg", shortcut: "/favicon.svg" },
  openGraph: { title: "地下百景｜地下100階を目指す探索RPG", description: "宝箱を探し、敵の予告を読んで切り抜けよう。", type: "website", locale: "ja_JP", images: [{url:"/og.png",width:1731,height:909,alt:"地下百景"}] },
  twitter: { card: "summary_large_image", title: "地下百景", description: "宝箱を探し、敵の予告を読んで切り抜けよう。", images: ["/og.png"] },
};
export default function RootLayout({children}:{children:React.ReactNode}){return <html lang="ja"><head><link rel="manifest" href="/manifest.webmanifest" /><meta name="theme-color" content="#10181c" /><meta name="mobile-web-app-capable" content="yes" /><meta name="apple-mobile-web-app-capable" content="yes" /><meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" /><link rel="apple-touch-icon" href="/favicon.svg" /><script src="/ranking-config.js" /><script type="module" src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon={'{"token":"5423cc0e6ea841d3bee5ec4b41162e50"}'} /></head><body>{children}</body></html>;}
