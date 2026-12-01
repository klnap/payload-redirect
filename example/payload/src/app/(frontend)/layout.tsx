export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body
        style={{ fontFamily: "system-ui", maxWidth: 860, margin: "3rem auto", padding: "0 1rem" }}
      >
        {children}
      </body>
    </html>
  );
}
