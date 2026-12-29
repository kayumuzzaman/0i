// Scaffold only: the chapter's code is copied in beside it by tools/nextjs-extract.mjs.
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
