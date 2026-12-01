export default async function Content({ params }: { params: Promise<{ path: string[] }> }) {
  const { path } = await params;
  return (
    <main>
      <h1>Content route</h1>
      <p>Requested path: /{path.join("/")}</p>
      <p>
        Change the matching redirect rule in Payload to inspect its real stored 301 or 302 response.
      </p>
      <a href="/">Home</a>
    </main>
  );
}
