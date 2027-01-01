# Inferred email confidence score

[`InferredEmailConfidenceScorer`](./InferredEmailConfidenceScorer.ts) combines domain, SMTP, and pattern evidence into a candidate score from 0 to 100. A candidate passes when its rounded score is greater than or equal to `passingScore`.

## Default configuration

Defaults are defined in [`src/config/config.ts`](../../config/config.ts).

| Setting        | Config key              | Default value |
| :------------- | :---------------------- | ------------: |
| Domain weight  | `weights.domainWeight`  |    `38` (38%) |
| SMTP weight    | `weights.smtpWeight`    |    `55` (55%) |
| Pattern weight | `weights.patternWeight` |      `7` (7%) |
| Passing score  | `passingScore`          |          `70` |

Weights must be finite, nonnegative numbers totaling exactly `1` or `100`. Percentages are normalized to fractions. The constructor clamps the passing score to `0..100`.

The domain exponent (`2`), pattern exponent (`1.2`), and sample-size adjustment (`0.65`) are constants in the scorer, not configuration settings.

## Application inputs

`scoreSingleCandidate(candidate, topPatterns)` receives the candidate's email, known pattern, domain confidence, catch-all status, and SMTP verification result, plus a map of observed pattern counts.

The website and web-search collectors return unscored email evidence. `DomainAndPatternAggregator` groups domain observations and counts known patterns only when the email has a valid domain and `patternEligible` is true. The pattern map spans the supplied evidence; it is not restricted to the candidate's domain.

`DomainConfidenceScorer` calculates domain confidence from aggregated observations and MX availability. Its separate defaults are source weight `26`, frequency weight `36`, substring weight `20`, MX weight `18`, and passing score `70`. The candidate scorer consumes the resulting numeric confidence; it does not recalculate these components or inspect the domain verification result.

`SMTPPatternFinder` submits accepted candidates from domains classified as `not-catch-all`. `WebPatternFinder` uses the most frequent observed pattern and the first ranked domain whose catch-all status is not `not-catch-all`, then passes its SMTP verification result to this scorer. When new web evidence is collected, it merges observations, enriches missing MX records, and rescores domains first.

## Scoring flow

```mermaid
flowchart TD
    A[Email inference candidate and pattern counts] --> B[Calculate domain contribution]
    A --> C[Calculate SMTP contribution]
    A --> D[Calculate pattern contribution]
    B --> E[Multiply by domain weight]
    C --> F[Multiply by SMTP weight]
    D --> G[Multiply by pattern weight]
    E --> H[Add weighted contributions]
    F --> H
    G --> H
    H --> I[Round up with Math.ceil]
    I --> J[Clamp to 0-100]
    J --> K{Score >= passingScore?}
    K -->|Yes| L[Return successful inference]
    K -->|No| M[Return failure reason]
```

```text
finalScore = clampScore(ceil(
  domainContribution * domainWeight
  + smtpContribution * smtpWeight
  + patternContribution * patternWeight
))
```

A successful result contains `success: true`, `confidence`, `pattern`, `inferredEmail`, and `catchAll`. A `conflicting` catch-all status is returned as `unknown`. A failing result contains `success: false` and the reason `Inference failed to meet the passing score of <passingScore>`.

## 1. Domain evidence

The candidate's domain confidence is clamped to `0..100`, normalized, and squared:

```text
domainContribution = 100 * (clampScore(domainConfidence) / 100) ** 2
```

Squaring discounts uncertain domain matches before applying the domain weight.

```mermaid
xychart-beta
    title "Domain contribution after squaring"
    x-axis "Raw domain confidence" [0, 20, 40, 60, 80, 100]
    y-axis "Contribution" 0 --> 100
    line [0, 4, 16, 36, 64, 100]
```

| Raw domain confidence | Domain contribution |
| --------------------: | ------------------: |
|                     0 |                   0 |
|                    50 |                  25 |
|                    80 |                  64 |
|                   100 |                 100 |

## 2. SMTP and catch-all evidence

Only an SMTP status of `rejected` returns zero. Every other status (`accepted`, `retryable`, `error`, or `unknown`) receives a contribution based on catch-all status:

| SMTP status             | Catch-all status           | SMTP contribution |
| :---------------------- | :------------------------- | ----------------: |
| `rejected`              | Any                        |                 0 |
| Any non-rejected status | `catch-all`                |                50 |
| Any non-rejected status | `unknown` or `conflicting` |                65 |
| Any non-rejected status | `not-catch-all`            |               100 |

```mermaid
xychart-beta
    title "SMTP contribution for non-rejected results"
    x-axis "Catch-all status" ["not-catch-all", "unknown", "conflicting", "catch-all"]
    y-axis "Contribution" 0 --> 100
    bar [100, 65, 65, 50]
```

The scorer has no separate SMTP acceptance gate. With the default weights, rejected SMTP cannot pass because domain and pattern evidence together contribute at most 45 points.

## 3. Email-pattern evidence

Pattern evidence combines the candidate pattern's share of observations with a sample-size adjustment:

```text
N = sum of all pattern counts
n = count for the candidate's pattern (0 if absent)
proportion = n / N
dominance = proportion ** 1.2
evidenceStrength = N / (N + 0.65)
patternContribution = 100 * clampScore(dominance * evidenceStrength)
```

If `N <= 0`, the contribution is `0`. An absent candidate pattern also contributes `0`. For nonnegative observation counts, `dominance * evidenceStrength` lies between `0` and `1`.

The exponent discounts less dominant patterns. The sample-size adjustment gives `6/8` more weight than `3/4`, despite their equal proportions.

```mermaid
xychart-beta
    title "Pattern contribution in the large-sample limit"
    x-axis "Candidate share of observed patterns" [0, 0.2, 0.4, 0.6, 0.8, 1]
    y-axis "Contribution" 0 --> 100
    line [0, 14.50, 33.30, 54.17, 76.51, 100]
```

Finite samples reduce these limiting values. One observation of the candidate's pattern gives a contribution of approximately `60.61`; one matching observation out of two gives approximately `32.85`.

## Default-weight examples

All rows below assume domain confidence `100`. Domain, SMTP, and pattern columns show weighted contributions. Final scores use the full-precision contributions before rounding up.

| Scenario                                             | Domain |  SMTP | Pattern | Final score | Result |
| :--------------------------------------------------- | -----: | ----: | ------: | ----------: | :----- |
| Accepted, not catch-all, no pattern evidence         |     38 |    55 |       0 |          93 | Pass   |
| Accepted, catch-all, candidate pattern 1/1           |     38 |  27.5 | ~4.2424 |          70 | Pass   |
| Accepted, catch-all, candidate pattern 1/2           |     38 |  27.5 | ~2.2996 |          68 | Fail   |
| Unknown SMTP, unknown catch-all, no pattern evidence |     38 | 35.75 |       0 |          74 | Pass   |
| Rejected SMTP, candidate pattern 1/1                 |     38 |     0 | ~4.2424 |          43 | Fail   |
