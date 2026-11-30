import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "ExamDesk | Local Practice Portal",
  description: "A local exam practice and question bank portal.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
