import "./globals.css";

export const metadata = {
  title: "PitchPanel",
  description: "Debate your startup idea with a panel of AI experts",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="font-sans antialiased min-h-screen">{children}</body>
    </html>
  );
}
