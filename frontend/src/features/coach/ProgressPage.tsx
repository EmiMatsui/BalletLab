import { useCallback, useState } from "react";
import type { UserApi } from "../../services/api";
import { count, formatDate } from "../history/labels";
import { LoadStatus } from "../../shared/LoadStatus";
import { roundDegrees } from "../motion/plie";
import { useLoad } from "../../shared/useLoad";
import { describeFocus, type Focus } from "./feedback";
import { type Advice, comparable, type Entry, recommend } from "./recommend";
import { TrendChart } from "./TrendChart";

interface Props {
  api: UserApi;
  onSignedOut: (reason: string) => void;
}

/** The server sends at most this many. */
const PROGRESS_LIMIT = 100;

const percent = (value: number) => `${Math.round(value * 100)}%`;

export function ProgressPage({ api, onSignedOut }: Props) {
  const load = useCallback(async () => {
    const [progress, profile] = await Promise.all([api.getProgress(), api.getProfile()]);
    return { items: progress.items, profile };
  }, [api]);
  const { state, retry } = useLoad(load, onSignedOut);
  if (state.phase !== "ready") {
    return (
      <main>
        <h1>Progress</h1>
        <LoadStatus state={state} retry={retry} />
      </main>
    );
  }

  const { items, profile } = state.data;
  const history = comparable(items);
  const oldestFirst = [...history.entries].reverse();
  const days = new Set(items.map((item) => new Date(item.practiced_at).toDateString())).size;
  const trend = (value: (entry: Entry) => number) =>
    oldestFirst.map((entry) => ({ label: formatDate(entry.practicedAt), value: value(entry) }));

  return (
    <main>
      <h1>Progress</h1>
      {!profile.keep_derived_data && (
        <p className="notice">
          Saving measurements is off, so new practice will not appear here. You can turn it on under{" "}
          <a href="#/settings">Settings</a>.
        </p>
      )}
      <AdviceCard
        advice={recommend(history.entries, profile.goals)}
        tooShort={history.tooShort > 0}
      />
      {items.length > 0 && (
        <section aria-labelledby="trends">
          <h2 id="trends">Over time</h2>
          <p>
            {items.length >= PROGRESS_LIMIT && "Your latest "}
            {count(items.length, "measured attempt")} on {count(days, "day")}.
          </p>
          {oldestFirst.length >= 2 ? (
            <div className="trends">
              <TrendChart
                title="Difference in depth"
                note="Deepest plié minus shallowest, in one attempt"
                points={trend((entry) => entry.measures.depthRange)}
                format={roundDegrees}
                atLeast={20}
              />
              <TrendChart
                title="Difference in length"
                note="Slowest plié minus quickest, as a share of the usual one"
                points={trend((entry) => entry.measures.tempoRange)}
                format={percent}
                atLeast={0.5}
              />
              <TrendChart
                title="Usual knee bend"
                note="Changes when the camera moves, so film from the same place"
                points={trend((entry) => entry.measures.depth)}
                format={roundDegrees}
                atLeast={90}
              />
            </div>
          ) : (
            <p>Measure two attempts with at least 3 pliés each to see how they change.</p>
          )}
          {oldestFirst.length > 0 && (
            <details>
              <summary>Show the numbers</summary>
              <div className="wide">
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Attempt</th>
                      <th scope="col">Pliés</th>
                      <th scope="col">Knee bend</th>
                      <th scope="col">Difference in depth</th>
                      <th scope="col">Difference in length</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.entries.map((entry) => (
                      <tr key={`${entry.sessionId}-${entry.ordinal}`}>
                        <th scope="row">
                          <EntryLink entry={entry} />
                        </th>
                        <td>{entry.measures.count}</td>
                        <td>{roundDegrees(entry.measures.depth)}</td>
                        <td>{roundDegrees(entry.measures.depthRange)}</td>
                        <td>{percent(entry.measures.tempoRange)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          )}
          <p className="detail">
            {history.tooShort > 0 &&
              `${count(history.tooShort, "attempt")} with fewer than 3 pliés left out. `}
            {history.incompatible > 0 &&
              `${count(history.incompatible, "attempt")} left out because they were measured in a different way, such as from another side. `}
            A smaller difference means more even pliés. It does not mean better pliés, and these
            estimates have not been checked against real dancers.
          </p>
        </section>
      )}
    </main>
  );
}

function EntryLink({ entry }: { entry: Entry }) {
  return (
    <a href={`#/sessions/${entry.sessionId}`}>
      {formatDate(entry.practicedAt)}, attempt {entry.ordinal}
    </a>
  );
}

function AdviceCard({ advice, tooShort }: { advice: Advice; tooShort: boolean }) {
  const [other, setOther] = useState(false);
  const start = (focus: Focus | null, label = "Practice this") => (
    <a className="button" href={focus ? `#/practice?focus=${focus}` : "#/practice"}>
      {label}
    </a>
  );
  if (advice.kind === "start") {
    return (
      <section className="notice" aria-labelledby="next">
        <h2 id="next">Where to start</h2>
        <p>
          {tooShort
            ? "Your measured attempts have fewer than 3 pliés, which is too few to compare. "
            : "There is nothing measured yet. "}
          {advice.focus
            ? `This comes from your own goals: ${describeFocus(advice.focus).title.toLowerCase()}.`
            : "Record 4 comfortable pliés, standing still before and after each one."}
        </p>
        {start(advice.focus, "Start practicing")}
      </section>
    );
  }
  if (advice.kind === "steady") {
    return (
      <section className="notice" aria-labelledby="next">
        <h2 id="next">What to work on next</h2>
        <p>
          Nothing stood out in your last {count(advice.looked, "measured attempt")}. Try one or two
          more pliés, or work on something the app cannot see, such as turnout, with a teacher.
        </p>
        {start(null, "Start practicing")}
      </section>
    );
  }
  const { best, alternative, looked, early } = advice;
  const chosen = other && alternative ? alternative : best;
  const text = describeFocus(chosen.focus);
  return (
    <section className="notice" aria-labelledby="next">
      <h2 id="next">What to work on next: {text.title.toLowerCase()}</h2>
      <p>{text.suggestion}</p>
      <p>
        <strong>Why:</strong> it stood out in {chosen.seenIn.length} of your last{" "}
        {count(looked, "measured attempt")}:
      </p>
      <ul className="evidence">
        {chosen.seenIn.slice(0, 3).map((entry) => (
          <li key={`${entry.sessionId}-${entry.ordinal}`}>
            <EntryLink entry={entry} />
          </li>
        ))}
      </ul>
      {early && (
        <p className="detail">This is an early guess, because there are fewer than 3 attempts.</p>
      )}
      <div className="actions">
        {start(chosen.focus)}
        {alternative && (
          <button className="secondary" onClick={() => setOther(!other)}>
            Suggest something else
          </button>
        )}
      </div>
    </section>
  );
}
