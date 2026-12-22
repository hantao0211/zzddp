import type { Metadata, Viewport } from "next";
import "./globals.css";
import "./assistant.css";
import "./homework.css";
import "./admin.css";
import "./status.css";
import "./reading.css";
import "./study-design.css";
import "./journal-design.css";
import "./interactions.css";
import "./growth-economy.css";
import "./practice.css";
import "./question-layout.css";
import "./theme.css";
import "./journal-buttons.css";
import "./journal-sections.css";
import "./journal-tiles.css";
import "./form-density.css";
import "./subject-badge.css";
import { AppInteractions } from "@/components/app-interactions";

export const metadata: Metadata = {
  title: "小步学习 · 每一步，都算数",
  description: "家庭学习助手：上传备忘录和纸质作业，自动分科、整理清单与检查缺项。",
  robots: { index: false, follow: false },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, colorScheme: "light dark", themeColor: [{ media: "(prefers-color-scheme: light)", color: "#f5efe5" }, { media: "(prefers-color-scheme: dark)", color: "#1c191d" }] };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="zh-CN"><body><AppInteractions>{children}</AppInteractions></body></html>;
}
