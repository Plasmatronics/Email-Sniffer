# Domain confidence score

`DomainConfidenceScorer` combines source-page evidence, domain frequency, and company-name similarity into a score from 0 to 100. It returns `Pass` when the score is greater than or equal to `passingScore`, and `Fail` otherwise

## Configuration

The constructor requires configuration; this service does not supply default weights or a default passing score.

| Setting           | Purpose                                                |
| :---------------- | :----------------------------------------------------- |
| `sourceWeight`    | Share of the score assigned to the source page         |
| `frequencyWeight` | Share assigned to domain frequency                     |
| `substringWeight` | Share assigned to company-name similarity              |
| `passingScore`    | Minimum overall score needed to pass; clamped to 0–100 |

Weights must be finite and nonnegative. They may be fractions totaling exactly `1` or percentages totaling exactly `100`; percentages are normalized to fractions. Other totals are rejected.

## Scoring flow

```mermaid
flowchart TD
    A[Source, candidate domain, company URL, and encounter counts] --> B[Normalize and validate domains]
    B --> C{Candidate and company domains valid?}
    C -->|No| D[Return Fail with confidence 0]
    C -->|Yes| E[Calculate source score]
    C -->|Yes| F[Calculate frequency score]
    C -->|Yes| G[Calculate substring score]
    E --> H[Multiply by source weight]
    F --> I[Multiply by frequency weight]
    G --> J[Multiply by substring weight]
    H --> K[Sum weighted contributions]
    I --> K
    J --> K
    K --> L{Score >= passingScore?}
    L -->|Yes| M[Return Pass]
    L -->|No| N[Return Fail]
```

```text
domainConfidence =
  sourceScore * sourceWeight
  + frequencyScore * frequencyWeight
  + substringScore * substringWeight
```

The final sum is neither rounded nor explicitly clamped. Each component is on a 0–100 scale for valid inputs, and the normalized weights total 1.

Each call recomputes the score from its inputs. It does not accept a previous confidence score or accumulate bonuses, so repeated calls with identical inputs produce the same score. The caller supplies encounter counts; the scorer does not collect or deduplicate observations.

## 1. Source-page evidence

Source evidence measures where the candidate was observed. The normalized source host must match the normalized company host. A leading `www.` is removed; other subdomains remain distinct.

On a matching host, the scorer takes the highest matching path-keyword score, with a minimum of 30. Multiple matching keywords do not add together.

| Path keyword                                       | Source score |
| :------------------------------------------------- | -----------: |
| `contact`                                          |          100 |
| `team`, `staff`, `leadership`, `people`, `privacy` |           90 |
| `about`, `legal`, `terms`                          |           80 |
| `careers`, `jobs`, `help`, `support`               |           70 |
| `press`, `media`, `newsroom`                       |           60 |
| `blog`, `news`                                     |           30 |
| Homepage or no matching keyword                    |           30 |
| Different source host or invalid source            |            0 |

For example, `/blog/contact` scores 100. A source URL that cannot be parsed for path scoring contributes 0.

An invalid source only removes source points; frequency and substring evidence can still contribute. An invalid candidate or company domain instead returns `Fail` with confidence 0 before scoring begins.

## 2. Domain-frequency evidence

Frequency combines the candidate's share of all domain encounters with a sample-size adjustment. The denominator is the total number of encounters, not the number of distinct domains.

```text
proportion = timesEncountered / totalDomainEncounters
dominance = proportion ^ 3 / (proportion ^ 3 + (1 - proportion) ^ 3)
evidenceStrength = totalDomainEncounters / (totalDomainEncounters + 0.65)
frequencyScore = dominance * evidenceStrength * 100
```

The cubic ratio creates an S-shaped curve: it suppresses shares below 50% and rewards shares above 50%. A domain with 10 of 40 encounters receives about 3.5 frequency points, while 30 of 40 receives about 94.9. These are scoring points, not measured prediction accuracy.

```mermaid
xychart-beta
    title "Domain frequency contribution out of 40 encounters"
    x-axis "Candidate domain encounters" [0, 5, 10, 15, 20, 25, 30, 35, 40]
    y-axis "Unweighted frequency score" 0 --> 100
    line [0, 0.29, 3.51, 17.48, 49.20, 80.92, 94.89, 98.11, 98.40]
```

The chart includes the sample-size adjustment for 40 total encounters. At 30 of 40, the frequency score is 94.89 before applying `frequencyWeight`.

| Candidate encounters | Total encounters | Frequency score |
| -------------------: | ---------------: | --------------: |
|                    1 |                1 |           60.61 |
|                    2 |                2 |           75.47 |
|                    3 |                4 |           82.95 |
|                    6 |                8 |           89.18 |
|                   10 |               40 |            3.51 |
|                   20 |               40 |           49.20 |
|                   30 |               40 |           94.89 |
|                   40 |               40 |           98.40 |

Counts must be integers satisfying `0 <= timesEncountered <= totalDomainEncounters`, with a positive total. Invalid counts contribute 0 frequency points; other evidence is still scored. Zero candidate encounters also contribute 0.

These are component scores, not overall confidence. With a 30% frequency weight, 30 of 40 encounters contributes about `94.8867 * 0.30 = 28.4660` overall points.

## 3. Company-name similarity

The scorer extracts each domain's name without its public suffix, then finds the longest shared contiguous substring.

```text
substringScore =
  longestCommonSubstringLength / longerDomainNameLength * 100
```

| Candidate / company                 | Compared names              | Longest shared substring | Substring score |
| :---------------------------------- | :-------------------------- | :----------------------- | --------------: |
| `wonderlabs.com` / `wonderlabs.com` | `wonderlabs` / `wonderlabs` | `wonderlabs`             |             100 |
| `wonder.com` / `wonderlabs.com`     | `wonder` / `wonderlabs`     | `wonder`                 |              60 |
| `abc.com` / `abcdef.com`            | `abc` / `abcdef`            | `abc`                    |              50 |
| `abc.com` / `xyz.com`               | `abc` / `xyz`               | None                     |               0 |
| `x.com` / `x.co.uk`                 | `x` / `x`                   | `x`                      |             100 |
| `ab.com` / `abc.com`                | `ab` / `abc`                | Short-name rule          |               0 |

If the shorter name has fewer than three characters, only an exact name match scores 100; every other match scores 0. The calculation ignores public suffix differences, so identical names under different suffixes receive the same substring score. It measures contiguous overlap, not edit distance or all shared characters.

An exact name match maximizes this component; it does not bypass the weighted calculation or guarantee an overall pass.

## Worked example

The application default configuration is:

```text
sourceWeight = 34%
frequencyWeight = 41%
substringWeight = 25%
passingScore = 70
```

```mermaid
pie title Illustrative maximum weighted contributions
    "Source (34 points)" : 34
    "Frequency (41 points)" : 41
    "Substring (25 points)" : 25
```

For candidate `wonder.com`, company `https://wonderlabs.com`, source `https://wonderlabs.com/contact`, and 30 of 40 encounters:

| Component                           | Raw score | Weight | Weighted points |
| :---------------------------------- | --------: | -----: | --------------: |
| Source                              |       100 |    34% |           34.00 |
| Frequency                           |   94.8867 |    41% |         38.9035 |
| Substring (`wonder` / `wonderlabs`) |        60 |    25% |           15.00 |
| **Total**                           |           |        |     **87.9035** |

The domain passes the default threshold of 70. Moving the same observation to an unrelated source host removes the 34 source points, giving about 53.9035 and a failure. With maximum source and frequency scores and a substring score of 25, the default weights produce 81.25. Displayed values are rounded for readability; the scorer uses the unrounded sum.
