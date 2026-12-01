export default function Home() {
  return (
    <main>
      <h1>Redirect producer</h1>
      <p>
        Payload Admin manages articles and redirect rules. Publish an article, then change its
        localized slug and publish to create a redirect.
      </p>
      <p>
        <a href="/admin">Open Payload Admin</a>
      </p>
      <p>
        Consumer: <a href="http://localhost:4000">http://localhost:4000</a>
      </p>
    </main>
  );
}
