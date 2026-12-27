import type { ReactNode } from "react";
import type { Plie } from "../coach/feedback";
import { analysePlie, type PlieAnalysis } from "../motion/plie";
import { PlieResults } from "./PlieResults";
import { coverage } from "../motion/poses";
import { VideoReview } from "./VideoReview";

interface Props {
  url: string;
  maxSeconds: number;
  goal?: string | null;
  /** The attempt before this one, to compare with. */
  previous?: Plie[] | undefined;
  /** Called once, when the video has been measured. */
  onMeasured?: (analysis: PlieAnalysis) => void;
  /** What to show below the measurements, such as whether they were saved. */
  after?: (analysis: PlieAnalysis) => ReactNode;
}

/** Finds and measures the pliés in a video. */
export function PoseReview({ url, maxSeconds, goal = null, previous, onMeasured, after }: Props) {
  return (
    <VideoReview
      url={url}
      maxSeconds={maxSeconds}
      action="Find my pliés"
      explanation="This finds your body positions and measures each plié, on your device. The video is not sent anywhere for it. The first time loads about 20 MB."
      failure="Your pliés could not be measured."
      analyse={analysePlie}
      onMeasured={onMeasured}
    >
      {({ analysis, poses, seek }) => (
        <>
          {coverage(poses).body > 0 && (
            <PlieResults analysis={analysis} goal={goal} previous={previous} onSeek={seek} />
          )}
          {after?.(analysis)}
        </>
      )}
    </VideoReview>
  );
}
