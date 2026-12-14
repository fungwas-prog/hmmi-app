<script lang="ts">
  // Only the test copy shows this: the church's records are on the live app.
  const isTestCopy = import.meta.env.VITE_FIREBASE_PROJECT_ID === 'hmmi-activity-book-test';
  const LIVE = 'https://hmmi-activity-book.web.app';
</script>

{#if isTestCopy}
  <div class="testcopy" role="note" data-testid="test-copy-notice">
    <p>This is the <b>test copy</b>: nothing entered here reaches the church's records.</p>
    <a class="go" href={LIVE}>Open the live app →</a>
  </div>
{/if}

<style>
  .testcopy {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem 1rem;
    max-width: 60rem;
    margin: 0 auto 0.75rem;
    padding: 0.6rem 1rem;
    border: 1px solid #f0c36d;
    border-radius: var(--radius);
    background: #fff4d6;
    color: #5c3d00;
    text-align: left;
  }
  p {
    margin: 0;
  }
  .go {
    display: inline-flex;
    align-items: center;
    min-height: var(--tap);
    padding: 0 1rem;
    border-radius: var(--radius);
    background: #5c3d00;
    color: #fff;
    font-weight: 700;
    text-decoration: none;
    white-space: nowrap;
  }
</style>
