# Inferred email confidence score

`InferredEmailConfidenceScorer` creates a candidate score on a scale of 0 to 100 by combining three things: domain, SMTP, and pattern evidence. A candidate passes when its score is >= to the configured `passingScore`.

## Default configuration

| Setting        | Default value |
| :------------- | ------------: |
| Domain weight  |         `38%` |
| SMTP weight    |         `55%` |
| Pattern weight |          `7%` |
| Passing score  |          `70` |

Weights may be supplied as fractions that total `1` or percentages that total `100`. The scorer normalizes percentages to fractions. It rejects amounts that do not total to 1 or 100.

## Scoring flow

```mermaid
flowchart TD
    A[Email inference candidate] --> B[Calculate domain contribution]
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

The calculation is:

```text
finalScore = ceil(
  domainContribution * domainWeight
  + smtpContribution * smtpWeight
  + patternContribution * patternWeight
)
```

## 1. Domain evidence

The raw domain confidence is first clamped to `0..100`, normalized to `0..1`, and raised to a polynomial. The score is applied onto a polynomial spectrum.

Raising to a polynomial makes high-confidence domain evidence disproportionately stronger and discounts uncertain domain matches as can be seen through the chart below.

```mermaid
xychart-beta
    title "Domain contribution after squaring"
    x-axis "Raw domain confidence" [0, 20, 40, 60, 80, 100]
    y-axis "Contribution" 0 --> 100
    line [0, 4, 16, 36, 64, 100]
```

Examples (to power of 2):

| Raw domain confidence | Domain contribution |
| --------------------: | ------------------: |
|                     0 |                   0 |
|                    50 |                  25 |
|                    80 |                  64 |
|                   100 |                 100 |

## 2. SMTP and catch-all evidence

SMTP evidence is calculated through adding discrete amounts:

| Evidence                                               | SMTP contribution |
| ------------------------------------------------------ | ----------------: |
| SMTP status is not `accepted`                          |                 0 |
| `accepted` and catch-all is `catch-all`                |                50 |
| `accepted` and catch-all is `unknown` or `conflicting` |                65 |
| `accepted` and catch-all is `not-catch-all`            |               100 |

```mermaid
xychart-beta
    title "SMTP contribution by verification result"
    x-axis "Catch-all status after accepted SMTP" ["not-catch-all", "unknown", "conflicting", "catch-all", "rejected"]
    y-axis "Contribution" 0 --> 100
    bar [100, 65, 65, 50, 0]
```

## 3. Email-pattern evidence

Pattern evidence measures how dominant the candidate's pattern is among the observed patterns, while applying a small-sample adjustment.

If the pattern map is empty, or the candidate's pattern is absent, the contribution is `0`.

Similar to domain scoring, this score is also applied onto a polynomial spectrum. We reward dominant patterns disproportionately more and than lesser-seen patterns. We also add a sample-size adjustment to punish very small samples; 3/4 should be granted less weight than 6/8.

```mermaid
xychart-beta
    title "Pattern contribution for a dominant candidate pattern"
    x-axis "Candidate share of observed patterns" [0, 0.2, 0.4, 0.6, 0.8, 1]
    y-axis "Contribution" 0 --> 100
    line [0, 14, 33, 57, 80, 100]
```

The graph above shows the large-sample shape. With only a few observations, `evidenceStrength` lowers these values further.

## Default-weight examples

With the default weights, an accepted SMTP result and a fully confident domain contribute as follows:

```mermaid
pie title Maximum weighted contribution by source
    "SMTP (55 points)" : 55
    "Domain (38 points)" : 38
    "Pattern (7 points)" : 7
```

| Scenario                                              | Domain | SMTP | Pattern | Final score | Result                |
| ----------------------------------------------------- | -----: | ---: | ------: | ----------: | --------------------- |
| Accepted, not catch-all, full domain                  |     38 |   55 |       0 |          93 | Passes                |
| Accepted, catch-all, full domain, 1 observed pattern  |     38 | 27.5 |    ~4.2 |          70 | Passes                |
| Accepted, catch-all, full domain, 50/50 pattern split |     38 | 27.5 |    ~2.3 |          68 | Fails at threshold 70 |
| Non-accepted SMTP, full domain, full pattern          |     38 |    0 |       7 |          45 | Fails                 |
