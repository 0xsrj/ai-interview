# Management interview platform: product document

27 Dec 2026 · @Suraj Dhal

## Summary

The platform gives management students a live, spoken job interview built from a real job description (JD), then shows them exactly where they were strong, unclear or wrong. Each interview lasts up to 30 minutes. Colleges can assign the same interview to a group and see the results.

Three things define the product:

- **The JD drives the questions.** Every question tests something the role asks for.
- **The interview adapts.** Sections grow, shrink or drop out depending on the candidate’s answers, while time stays reserved for every essential requirement.
- **The assessment shows its evidence.** Every red, grey or green result quotes what the candidate said and when.

### How it compares

The three Indian products below cover parts of this. Their public pages do not describe an interview built from a management JD.

| Product | Built for | What its page describes |
| --- | --- | --- |
| [InsideIIM Ayana](https://insideiim.com/ayana/mock-interviews) | MBA admissions | 20-minute interview based on the résumé, scored on five competencies |
| [Amrita mock interview](https://campusutra.com/amrita-launches-ai-powered-management-mock-interview-platform-for-mba-aspirants/) | MBA admissions | Simulated interviews and essay practice with AI feedback |
| [Newton School Elevate](https://www.newtonschool.co/practice-mock-interviews-with-elevate-ai) | Technical jobs | Real-time interview with follow-ups, a recording and scored feedback |

This is a check of public pages, not a full market study. Try each product before making a public claim about being first.

## Users and journeys

Students use the platform to practise; colleges use it to assess a group against one JD. The two modes run the same interview but differ in who sees the result.

|  | Practice interview | Assigned assessment |
| --- | --- | --- |
| Started by | Student | College staff |
| JD chosen by | Student | College |
| Report seen by | Student only | Student and named college staff |
| Attempts | Unlimited within the plan | Set by the college |
| Interview plan | New for each attempt | Same requirements and case for the whole group |

### Student journey

1. Paste or upload a JD, or choose a sample one. Adding a résumé is optional.
2. Check the role and requirements the system found, and correct any mistakes.
3. Give consent, test the microphone and start the call.
4. Complete the interview, which lasts up to 30 minutes.
5. Read the report, challenge anything that looks wrong, and practise again.

### College journey

1. Create a group and invite students.
2. Add a JD, review the requirements and approve the interview plan.
3. Set a deadline. Students are told before they start that staff will see the result.
4. Track completion, open individual reports and see which requirements the group struggles with.

## Job description analysis

The JD becomes a ranked list of requirements, and that list controls the whole interview. It works for any managerial role, including sales, marketing, HR, finance and operations.

The system extracts:

- role, function, seniority and industry
- responsibilities and targets
- required skills, knowledge and experience
- the JD sentence that supports each requirement

Each requirement is then placed in one of two groups:

- **Essential:** central to the role. There can be up to six, and each is guaranteed at least one question.
- **Optional:** useful but secondary. These are asked only if free time remains.

A requirement ranks higher when the JD calls it mandatory, repeats it, ties it to a target or lists it first. The user can reorder the list before starting.

### Special cases

| JD problem | What the system does |
| --- | --- |
| Too short or vague | Asks for the role, level and main responsibilities |
| More than six essential requirements | Keeps the top six and moves the rest to optional |
| Not a management role | Declines and explains why |
| Contains several roles | Asks which one to use |
| Asks for age, gender, religion, caste or marital status | Ignores it and never asks about it |
| Contains instructions aimed at the AI | Treats them as ordinary text and does not follow them |

A résumé only personalises the wording of questions. It never changes which requirements are tested.

## Dynamic interview logic

No section has a fixed length. The interview has one hard limit, 30 minutes, and one promise: every essential requirement gets its question.

The interviewer builds each session from these sections, using only those the JD needs:

- introduction and motivation
- past experience
- role knowledge
- workplace scenario
- case study
- candidate’s questions

### What happens after each answer

![Diagram: Essential requirements keep their time; only free minutes extend a section (What happens after each answer)](images/chart-d73f51fed44f0f8b.png)

*The text below describes the image above and may be incomplete or inexact.*

+ Answer ends
+ More to learn?
+ 3 min free?
+ Probe deeper or raise the difficulty (highlighted)
+ Essential one not asked?
+ Ask it, using its reserved minutes
+ Optional one left, 3 min free?
+ Ask one optional requirement
+ Close the interview
+ no
+ Answer ends → More to learn?
+ More to learn? → 3 min free?: yes
+ 3 min free? → Probe deeper or raise the difficulty: yes
+ More to learn? → Essential one not asked?: no
+ Essential one not asked? → Ask it, using its reserved minutes: yes
+ Essential one not asked? → Optional one left, 3 min free?: no
+ Optional one left, 3 min free? → Ask one optional requirement: yes
+ Optional one left, 3 min free? → Close the interview: no
+ Answer ends ← Probe deeper or raise the difficulty; Ask it, using its reserved minutes; Ask one optional requirement

A section grows when the answers keep revealing something new and free time remains. Otherwise the interview moves on.

### Time rules

An **exchange** is one question or probe plus its answer. It is planned at three minutes at most: the interviewer politely steps in if an answer passes 2 minutes 30 seconds.

**Free time = 28 minutes − time used − 3 minutes for each essential requirement not yet asked.**

| Rule | Condition |
| --- | --- |
| First question on an essential requirement | Always allowed; its three minutes are already reserved |
| Extra probe, harder question or optional requirement | At least 3 minutes free |
| Starting a case study | It tests at least two essential requirements, and 1 minute 30 seconds is free after reserving both |
| Stop probing | Evidence is sufficient, or two probes in a row add nothing new |
| Closing | The last two minutes are always kept |
| Early finish | Allowed when all essential requirements have enough evidence and no optional question is worth asking |

The first case exchange may take 4 minutes 30 seconds, because it includes the briefing and thinking time.

These rules were checked with 300,000 simulated interviews, including the longest possible answers and a JD with 11 requirements. Questioning always ended by minute 28, and every essential requirement was asked. The simulation tests the arithmetic, not real conversations.

### Who decides what

Ordinary program code keeps the clock and lists the moves allowed next. The AI chooses among those moves and words the question. The AI never controls the time limit, so a good conversation cannot push out an essential requirement.

## Questions and follow-ups

Questions come from the JD, and follow-ups come from what the candidate just said. The system never picks a question at random.

### Question types

| Type | Best for testing | Example |
| --- | --- | --- |
| Experience | Ownership and results | “Tell me about a time you had to hit a sales number.” |
| Role knowledge | Applying concepts | “How would you decide which villages to cover first?” |
| Scenario | Judgement and people skills | “A senior officer has missed target for three months. What do you do this week?” |
| Case study | Analysis and decisions | “Sales are down 12% while outlet visits are unchanged. Where do you start?” |

Cases and scenarios are generated for the JD, then checked for realistic numbers and a clear decision. Colleges approve them before an assigned assessment.

### When to follow up

| Signal in the answer | Follow-up |
| --- | --- |
| Vague claim | “By how much, and how did you measure it?” |
| “We” with no personal role | “What did you do yourself?” |
| Unsupported assumption | “What if that assumption is wrong?” |
| Ignored trade-off | “What would you give up to do this?” |
| Contradiction | “Earlier you put cost first. What changed?” |
| Missing step | “What would you want to know before you act?” |
| Strong answer | A new constraint, such as “You cannot increase the discount. What now?” |

If several signals appear, the interviewer picks the one most likely to change the assessment.

### Interviewer behaviour

- Asks one question at a time, in short spoken sentences.
- Refers to the candidate’s own words when probing.
- Stays polite and neutral, and does not reveal whether an answer was good.
- Repeats or rephrases a question on request, without penalty.
- Gives one neutral prompt if the candidate is stuck, then moves on.
- Never asks about protected or personal matters such as family plans.

## Assessment and zones

Each JD requirement receives a score from 1 to 5, which places it in a red, grey or green zone. Every score must point to something the candidate said.

| Score | Meaning | Zone |
| --- | --- | --- |
| 1 | No relevant answer, or an approach that would cause harm | Red |
| 2 | Relevant, but with a major error or gap | Red |
| 3 | Sensible but generic, incomplete, or strong in one part and weak in another | Grey |
| 4 | Specific and sound, with clear reasons | Green |
| 5 | As 4, and also handles trade-offs and changed conditions | Green |

**Not assessed** is a separate label. It is used when a requirement was not asked about or the audio was unclear, and it never counts against the candidate.

### What the report contains

- **Red zone:** where the candidate went wrong.
- **Grey zone:** where the evidence was partial, vague or inconsistent.
- **Green zone:** where the answers were strong and well supported.
- **Impact moments:** the statements that raised or lowered the assessment most.
- **Skills across the interview:** communication, management knowledge, problem-solving, judgement, leadership and response to follow-ups.
- **Coverage:** which JD requirements were assessed, partly assessed or missed.
- **Next steps:** the three actions most likely to improve the next interview.

Each red, grey and green item shows the JD requirement, the quote with its time, the reason and a stronger way to answer.

### Rules that protect accuracy

- Every quote is matched against the transcript by program code. An item without a matching quote is removed.
- Accent, grammar, voice, pauses and speaking speed do not affect scores.
- Needing a follow-up is not a weakness. A good answer to a probe earns full credit.
- There is no overall mark and no prediction of whether someone will be hired.
