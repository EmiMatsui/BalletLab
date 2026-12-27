# Checking the app against real pliés

This compares what the app measures with what you count and measure by hand. Until it has been done with real dancers, the app makes no claim about accuracy.

Everything stays in `accuracy-data/` on your computer. Git ignores that folder, and nothing in it is sent anywhere. Do not put the v1 videos in it.

## 1. Film

- **Ask first.** Film yourself, or people who agree to be filmed for testing this app. For anyone under 18, ask a parent or guardian too. Delete a video if its dancer asks.
- **Dance as usual.** Warm up, do nothing new or deeper for the camera, and stop if anything hurts.
- **Use a still camera**, with the whole body in the picture from head to feet, no more than 4 metres away. Each video can be up to 60 seconds long.

A useful first round is about 12 videos with 4 to 6 pliés each. More dancers teach you more than more videos of one dancer.

| Videos | What to film |
|---|---|
| 3 | Demi-pliés from the front, diagonal and side |
| 3 | Different depths and speeds in one video, from the same three places |
| 2 | Grand pliés |
| 2 | Harder conditions: a skirt or loose trousers, dim light, a barre in front of the legs |
| 2 | No pliés: walking, tendus, relevés, standing and talking |

Keep the difficult videos in the check. Leaving out the ones that go wrong makes the result look better than it is.

## 2. Count and measure by hand

**Do this before seeing the app's answer**, or it will influence yours. The command below refuses to run until every video has a count.

Run `make accuracy` once. It creates the folder and two empty sheets. Put the videos in `accuracy-data/videos/`, then fill in the sheets with any spreadsheet program and save them as CSV.

**`videos.csv`** has one line per video:

| Column | What to write |
|---|---|
| `file` | The file name, such as `front-1.mov` |
| `dancer` | A code, such as `A`. No names |
| `camera` | `front`, `diagonal` or `side` |
| `conditions` | Anything special, such as `long skirt`. May be empty |
| `plies` | How many pliés you see. `0` is a useful answer |

**`plies.csv`** has one line per plié. It is optional, but without it a missed plié and an invented one cancel out, and depth is not checked. For each video, describe all its pliés or none.

| Column | What to write |
|---|---|
| `file`, `plie` | The file name, and 1, 2, 3… |
| `deepest_s` | When the plié is deepest, in seconds from the start of the video. Needed |
| `start_s`, `end_s` | When the knees start to bend, and when they are straight again. May be empty |
| `knee_bend_deg` | The deepest knee bend. Leave it empty unless the knees open sideways in the picture |

To measure a knee bend, pause at the deepest moment. Hold a protractor on the screen with its centre on the knee, one arm towards the hip joint and the other towards the ankle. **The knee bend is 180 minus that angle**, so a straight leg is 0. If both legs are clear, use their average, as the app does.

**Measure only videos in which the knees open sideways in the picture**, usually those from the front. The app estimates the real bend from how much shorter the legs look. A knee that points at the camera looks straighter on the screen than it is, so your number and the app's would differ even if both were right.

Your own measurements vary too. Measure five pliés again on another day without looking at the first numbers. The app cannot be shown to be more exact than the difference between your two tries.

## 3. Compare

With the app running (`make up`) and Google Chrome installed:

```sh
make accuracy          # takes about as long as the videos last
make accuracy-report   # after correcting a sheet, without measuring again
```

Close other heavy programs first. A busy computer skips pictures, and the report says when that happened. The report is saved as `accuracy-data/report.md`.

## 4. Read the result

- **Refused videos** are not mistakes. The app should decline when it cannot see well enough. Many refusals still make it less useful.
- **Missed and extra pliés** matter most, because feedback and progress build on them.
- **Knee bend:** feedback mentions a difference between pliés from about 10°. If the line "after removing the difference shared by a whole video" is often near or above that, the feedback on depth cannot be trusted yet.

Look for patterns, such as one camera position or one kind of clothing, before changing any setting. If a setting is changed because of these videos, check the change on **new** videos. A setting adjusted to fit some videos will always look good on them.

The report contains file names and dancer codes, so keep it private. If you share results, share totals, with the number of videos and dancers beside them.
