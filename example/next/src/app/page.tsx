export default function Home() {
  return (
    <main>
      <h1>Redirect consumer</h1>
      <p>
        This Next proxy looks up active rules in the Payload-owned redirects collection and returns
        the stored 301 or 302 response.
      </p>
      <nav>
        <a href="/articles/local-redirect">English article</a> ·{" "}
        <a href="/fr/articles/redirection-locale">Article français</a> ·{" "}
        <a href="/old-guide">Manual example</a>
      </nav>
      <p>
        Manage source content and redirect rules in{" "}
        <a href="http://localhost:3900/admin">Payload Admin</a>.
      </p>
      <small>
        Try changing a published article slug in Payload, then request its previous path here.
      </small>
    </main>
  );
}
