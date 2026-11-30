import type { Metadata } from "next";
import "./globals.css";

const themeInitializationScript = `
  const savedTheme = localStorage.getItem("examdesk-theme");
  document.documentElement.dataset.theme =
    savedTheme === "light" || savedTheme === "dark"
      ? savedTheme
      : window.matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light";
`;

export const metadata: Metadata = {
  title: "ExamDesk | Local Practice Portal",
  description: "A local exam practice and question bank portal.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitializationScript }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
