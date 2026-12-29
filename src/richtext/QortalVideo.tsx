/**
 * A video in a product description: a 16:9 panel with Play. Nothing is
 * asked of the node until the buyer presses it; then the video is fetched
 * from peers if it has to be (qdn/resourceStatus.ts, with progress) and
 * plays in the browser's own player, in its own shape (Simon: "make sure
 * that the video plays in its format, not only horizontal"): once the video
 * says its size, the panel takes it, a tall one no higher than the screen
 * allows. Until then it shows the video's thumbnail when the seller gave it
 * one (Simon, 2026-10-23), else a Q-Tube video's own (Simon, 2026-10-27),
 * in the picture's own shape, read only once near the screen. Under it: its title, who published it, and Open in Q-Tube when it
 * came from there.
 */
import { useEffect, useRef, useState } from "react";
import { useInView } from "react-intersection-observer";
import { Box, Button, CircularProgress, IconButton, Link, Typography } from "@mui/material";
import PlayArrowRoundedIcon from "@mui/icons-material/PlayArrowRounded";
import { ResourceUnavailableError, resourceUrl, waitForResource } from "../qdn/resourceStatus";
import { resourcePath } from "../qdn/search";
import type { VideoEmbed } from "./embeds";
import { useOpenQortalLink } from "./QortalText";
import { useQtubeThumbnail } from "./useQtubeThumbnail";
import { t, tc } from "../i18n/i18n";

type Phase = "idle" | "fetching" | "ready" | "failed";

export function QortalVideo({ embed }: { embed: VideoEmbed }) {
  const openLink = useOpenQortalLink();
  const [phase, setPhase] = useState<Phase>("idle");
  const [percent, setPercent] = useState<number | null>(null);
  const [problem, setProblem] = useState("");
  // The video's own width / height, once it is known; 16:9 until then.
  const [aspect, setAspect] = useState<number | null>(null);
  // The seller's thumbnail, else Q-Tube's; a picture that fails to load gives way to the next.
  const [failed, setFailed] = useState<string[]>([]);
  const { ref: panel, inView } = useInView({ triggerOnce: true, rootMargin: "200px 0px" });
  const own = embed.thumbnail ? resourcePath("THUMBNAIL", embed.thumbnail.name, embed.thumbnail.identifier) : null;
  const qtube = useQtubeThumbnail(embed, inView && (!own || failed.includes(own)));
  const thumb = [own, qtube].find((src): src is string => !!src && !failed.includes(src)) ?? null;
  const stop = useRef<AbortController | null>(null);
  useEffect(() => () => stop.current?.abort(), []);
  const title = embed.title || t("Video");
  const ref = { service: "VIDEO" as const, name: embed.name, identifier: embed.identifier };

  const play = async () => {
    stop.current?.abort();
    const controller = new AbortController();
    stop.current = controller;
    setPhase("fetching");
    setPercent(null);
    try {
      await waitForResource(ref, {
        signal: controller.signal,
        onStatus: (s) => setPercent(s.status === "DOWNLOADING" || s.status === "DOWNLOADED" ? Math.round(s.percentLoaded ?? 0) : null),
      });
      if (!controller.signal.aborted) setPhase("ready");
    } catch (error) {
      if (controller.signal.aborted) return;
      setProblem(error instanceof ResourceUnavailableError ? error.message : t("Your node couldn't get the video right now."));
      setPhase("failed");
    }
  };

  return (
    <Box component="figure" sx={{ m: 0, display: "flex", flexDirection: "column", gap: 0.75 }}>
      <Box
        ref={panel}
        sx={{
          position: "relative",
          width: "100%",
          aspectRatio: aspect ? `${aspect}` : "16 / 9",
          // A tall video: no higher than most of the screen, centred.
          ...(aspect && { maxWidth: `calc(min(75dvh, 640px) * ${aspect})`, mx: "auto" }),
          borderRadius: 2,
          overflow: "hidden",
          bgcolor: "common.black",
          color: "common.white",
          display: "grid",
          placeItems: "center",
        }}
      >
        {phase === "ready" ? (
          <Box
            component="video"
            controls
            autoPlay
            playsInline
            preload="metadata"
            src={resourceUrl(ref)}
            aria-label={title}
            onLoadedMetadata={(event) => {
              const { videoWidth, videoHeight } = event.currentTarget as HTMLVideoElement;
              if (videoWidth > 0 && videoHeight > 0) setAspect(videoWidth / videoHeight);
            }}
            sx={{ width: "100%", height: "100%", display: "block", bgcolor: "common.black" }}
          />
        ) : phase === "fetching" ? (
          <Box role="status" sx={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 1, p: 2, textAlign: "center" }}>
            <CircularProgress color="inherit" size={32} />
            <Typography variant="body2">
              {percent !== null && percent > 0 ? t("Getting the video from peers… {percent} %", { percent }) : t("Getting the video from peers…")}
            </Typography>
          </Box>
        ) : phase === "failed" ? (
          <Box role="alert" sx={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 1, p: 2, textAlign: "center" }}>
            <Typography variant="body2">{problem}</Typography>
            <Button variant="outlined" color="inherit" onClick={play} sx={{ minHeight: 44 }}>
              {t("Try again")}
            </Button>
          </Box>
        ) : (
          <>
            {thumb && (
              <Box
                component="img"
                src={thumb}
                alt=""
                loading="lazy"
                decoding="async"
                onLoad={(event) => {
                  // The panel takes the picture's shape until the video says its own.
                  const { naturalWidth, naturalHeight } = event.currentTarget as HTMLImageElement;
                  if (naturalWidth > 0 && naturalHeight > 0) setAspect((a) => a ?? naturalWidth / naturalHeight);
                }}
                onError={() => setFailed((list) => [...list, thumb])}
                sx={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", display: "block" }}
              />
            )}
            <IconButton
              aria-label={t("Play video: {title}", { title })}
              onClick={play}
              sx={{
                position: "relative",
                width: 72,
                height: 72,
                bgcolor: "primary.main",
                color: "primary.contrastText",
                boxShadow: 3,
                "&:hover": { bgcolor: "primary.dark" },
              }}
            >
              <PlayArrowRoundedIcon sx={{ fontSize: 44 }} />
            </IconButton>
          </>
        )}
      </Box>
      <Box component="figcaption" sx={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", columnGap: 1.5, rowGap: 0.25 }}>
        <Typography variant="body2" sx={{ fontWeight: 600, overflowWrap: "anywhere" }}>
          {title}
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ overflowWrap: "anywhere" }}>
          {tc("publisher", "by {name}", { name: embed.name })}
        </Typography>
        {embed.link?.toLowerCase().startsWith("qortal://app/q-tube/") && (
          <Link href={embed.link} onClick={(event) => openLink(event, embed.link!)} className="qortal-link" variant="body2" underline="always" sx={{ display: "inline-flex", alignItems: "center", minHeight: 44 }}>
            {t("Open in Q-Tube")}
          </Link>
        )}
      </Box>
    </Box>
  );
}
