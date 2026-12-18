<script lang="ts">
  /**
   * A short how-to video for a help topic. Nothing is downloaded until someone taps Watch,
   * and it needs the internet (it is not kept for offline use). It has a voice: turn the sound up; the words are also on the screen.
   */
  import Icon from './Icon.svelte';
  import type { GuideTopic } from '../../shared/guide';

  let { video }: { video: NonNullable<GuideTopic['video']> } = $props();
  let playing = $state(false);
  let failed = $state(false);
</script>

<div class="vid" data-testid="help-video">
  {#if !playing}
    <button type="button" class="watch" onclick={() => (playing = true)} aria-label="Watch the video: {video.title}">
      <img src={video.poster} alt="" loading="lazy" />
      <span class="play"><Icon name="video" size={28} /></span>
      <span class="label">Watch the video: {video.title} <small>({video.length})</small></span>
    </button>
  {:else}
    <!-- The words are on the screen as captions, so there is no separate track. -->
    <!-- svelte-ignore a11y_media_has_caption -->
    <video
      controls
      autoplay
      playsinline
      preload="metadata"
      poster={video.poster}
      src={video.src}
      aria-label={video.title}
      onerror={() => (failed = true)}
    ></video>
    {#if failed}
      <p class="muted" role="alert">
        The video could not be played. It needs the internet: connect and try again. The steps below say the same.
      </p>
    {/if}
  {/if}
</div>

<style>
  .vid {
    display: grid;
    gap: 0.4rem;
    max-width: 22rem;
    margin: 0 0 0.6rem;
  }
  .watch {
    position: relative;
    display: block;
    width: 100%;
    padding: 0;
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    overflow: hidden;
    background: #1f2a6b;
    cursor: pointer;
    text-align: left;
    color: #fff;
  }
  .watch img {
    display: block;
    width: 100%;
    max-height: 17rem;
    object-fit: cover;
    object-position: top;
    opacity: 0.55;
  }
  .play {
    position: absolute;
    top: 38%;
    left: 50%;
    transform: translate(-50%, -50%);
    width: 3.4rem;
    height: 3.4rem;
    border-radius: 50%;
    display: grid;
    place-items: center;
    background: #fff;
    color: #1f2a6b;
  }
  .label {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    padding: 0.6rem 0.75rem;
    font-weight: 600;
    background: linear-gradient(transparent, rgb(0 0 0 / 0.75));
  }
  .label small {
    font-weight: 400;
    opacity: 0.9;
  }
  video {
    width: 100%;
    max-height: 70dvh;
    border-radius: var(--radius);
    background: #000;
  }
  .muted {
    margin: 0;
    color: var(--c-muted);
    font-size: var(--text-sm);
  }
</style>
