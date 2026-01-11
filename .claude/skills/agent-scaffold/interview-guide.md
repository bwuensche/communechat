# Interview Guide for Project Setup

Complete question bank for gathering project information. Use progressive disclosure: start with Phase 1, drill deeper based on responses.

## Interview Principles

### Techniques That Work

1. **Examples over abstractions**
   - ❌ "Describe the authentication flow"
   - ✅ "Walk me through what happens when a user logs in"

2. **Trade-off questions reveal priorities**
   - "If you had to choose: fast but less accurate, or slower but precise?"
   - "What's more important: feature completeness or stability?"

3. **Anti-requirements clarify scope**
   - "What should this explicitly NOT do?"
   - "What's a feature request you'd reject?"

4. **Scenario-based questions surface edge cases**
   - "What happens when the API is down?"
   - "What if two users edit the same thing?"

5. **Constraint questions reveal architecture**
   - "What can't change? What's fixed?"
   - "What existing systems must this work with?"

6. **Success criteria make acceptance clear**
   - "How will you know this feature is done?"
   - "What would a user be able to do that they can't now?"

### Interview Flow

```
Start Broad → Identify Key Areas → Drill Deep → Capture History → Confirm
     ↓              ↓                  ↓              ↓            ↓
  Vision      Architecture        Features      Learnings    Summarize
  (2-3 Q)       (3-4 Q)          (per feature)   (1-2 Q)     & Verify
```

---

## Phase 1: Vision & Scope

**Goal**: Understand the "why" and boundaries.

### Required Questions

**Q1.1: The Elevator Pitch**
> "In one or two sentences, what does this project do and who is it for?"

*Listen for*: Target users, core value proposition, domain

**Q1.2: MVP vs Full Vision**
> "What's the minimum that would make this useful? What's the dream version?"

*Listen for*: Priority features, nice-to-haves, timeline hints

**Q1.3: Anti-Scope**
> "What should this project explicitly NOT do? What's out of scope?"

*Listen for*: Boundaries, rejected features, focus areas

### Optional Deep-Dive

**Q1.4: Success Metrics**
> "How will you measure if this project is successful?"

**Q1.5: Existing Solutions**
> "What do people use today? Why isn't that good enough?"

---

## Phase 2: Architecture & Technical Decisions

**Goal**: Understand components, constraints, and technical choices.

### Required Questions

**Q2.1: System Components**
> "Walk me through the main parts of the system. What are the big pieces?"

*Prompt if stuck*: "Is there a frontend? Backend? Database? External services?"

**Q2.2: External Dependencies**
> "What external services, APIs, or systems does this need to work with?"

*Listen for*: Auth providers, databases, third-party APIs, existing systems

**Q2.3: Core Data Entities**
> "What are the main 'things' in your system? (Users, Orders, Posts, etc.)"

*Follow up*: "How do they relate to each other?"

**Q2.4: Technical Constraints**
> "What technical decisions are already made? What can't change?"

*Listen for*: Language requirements, hosting, compliance, existing code

### Optional Deep-Dive

**Q2.5: Scale Expectations**
> "How many users/requests/items do you expect? Now vs. future?"

**Q2.6: Failure Scenarios**
> "What happens when [external service] is down? What's critical vs. nice-to-have uptime?"

**Q2.7: Security Requirements**
> "Any specific security, privacy, or compliance needs?"

---

## Phase 3: Feature Backlog

**Goal**: Build prioritized list of features with enough detail for agents to implement.

### Initial Feature Gathering

**Q3.1: Feature Brainstorm**
> "Let's list all the features you can think of. Don't worry about order yet."

*Capture as bullet list, no judgment*

**Q3.2: Priority Sorting**
> "Now let's order these. What's #1 - the thing you need first?"

*Walk through list, assign priority: P0 (MVP), P1 (important), P2 (nice-to-have)*

### Per-Feature Deep Dive (for P0 and P1 features)

**Q3.3: User Story**
> "For [feature], walk me through exactly what a user would do."

**Q3.4: Acceptance Criteria**
> "How do I know when [feature] is done? What must be true?"

*Push for specifics*: "What inputs? What outputs? What edge cases?"

**Q3.5: Dependencies**
> "Does [feature] need anything else to be built first?"

*Builds dependency graph for parallelization*

**Q3.6: Complexity Estimate**
> "Gut feel: is this small (hours), medium (days), or large (week+)?"

### Parallelization Analysis

**Q3.7: Integration Points**
> "Which features touch the same parts of the system?"

*Identifies where parallel agents might conflict*

**Q3.8: Independent Workstreams**
> "Looking at these features, which could be built completely independently?"

---

## Phase 4: Conventions & Quality

**Goal**: Establish coding standards, testing strategy, and workflow.

### Required Questions

**Q4.1: Language & Framework**
> "What language and frameworks are you using?"

**Q4.2: Testing Strategy**
> "What level of testing do you want? (Unit? Integration? E2E? All?)"

*Follow up*: "Any specific test frameworks or patterns?"

**Q4.3: Existing Patterns**
> "Any existing codebases or patterns you want to follow?"

### Optional Deep-Dive

**Q4.4: Code Style**
> "Any strong preferences on code style? Linters already in use?"

**Q4.5: CI/CD**
> "What should happen when code is pushed? Any existing pipelines?"

**Q4.6: Documentation Standards**
> "How much inline documentation do you want? Docstrings? Comments?"

---

## Phase 5: Known Issues & History (NEW)

**Goal**: Capture existing knowledge to prevent repeated mistakes.

### Required Questions

**Q5.1: Existing Gotchas**
> "Are there any known bugs, quirks, or gotchas in existing code/systems?"

*Document for LEARNINGS.md*

**Q5.2: Environment Issues**
> "Any environment-specific issues? (Local dev, CI, production differences?)"

*Listen for*: Port conflicts, version requirements, config differences

### Optional Deep-Dive

**Q5.3: Past Failures**
> "Any past project failures or antipatterns you want to explicitly avoid?"

*Creates "Patterns to Avoid" in LEARNINGS.md*

**Q5.4: Tribal Knowledge**
> "What do experienced team members know that new people always ask about?"

*Document as learnings or concepts*

---

## Phase 6: Summary & Confirmation

Always end with confirmation.

### Summary Template

> "Let me summarize what I've gathered:
> 
> **Project**: [elevator pitch]
> 
> **Main Components**: [list]
> 
> **Core Features (MVP)**:
> 1. [feature] - [brief description]
> 2. [feature] - [brief description]
> 
> **Key Technical Decisions**:
> - Language: [X]
> - [Other constraints]
> 
> **Testing**: [strategy]
> 
> **Known Gotchas**: [list any captured]
> 
> Does this capture it correctly? What did I miss?"

### Final Questions

**Q6.1: Anything Else?**
> "Is there anything important I didn't ask about?"

**Q6.2: Red Flags**
> "Any past project failures or patterns you want to avoid?"

---

## Interview Output Format

After the interview, compile into this structure for the scaffold script:

```json
{
  "project": {
    "name": "project-name",
    "description": "Elevator pitch",
    "type": "app|lib|api|monorepo",
    "language": "python|typescript|rust|go"
  },
  "architecture": {
    "components": [
      {"name": "component", "description": "what it does", "type": "frontend|backend|service|library"}
    ],
    "external_services": ["service1", "service2"],
    "data_entities": [
      {"name": "Entity", "description": "what it represents", "relationships": ["OtherEntity"]}
    ],
    "constraints": ["constraint1", "constraint2"]
  },
  "features": [
    {
      "id": "F001",
      "title": "Feature name",
      "priority": "P0|P1|P2",
      "description": "What it does",
      "acceptance_criteria": ["criterion1", "criterion2"],
      "dependencies": ["F000"],
      "size": "S|M|L",
      "parallelizable": true
    }
  ],
  "conventions": {
    "testing": "unit|integration|e2e|all",
    "test_framework": "pytest|jest|etc",
    "style": "style guide or linter",
    "ci_cd": "description or null"
  },
  "known_issues": {
    "gotchas": ["gotcha1", "gotcha2"],
    "environment": {
      "local": ["issue1"],
      "ci": ["issue2"],
      "production": ["issue3"]
    },
    "antipatterns": ["pattern to avoid"]
  }
}
```

---

## Quick Interview (Time-Constrained)

If limited time, ask only these 6 questions:

1. "What does this do and who's it for?" (Vision)
2. "What are the main components?" (Architecture)
3. "What are the top 3 features for MVP?" (Features)
4. "What language/framework?" (Technical)
5. "Anything that absolutely must not break?" (Constraints)
6. "Any existing bugs or gotchas to know about?" (History)

Then iterate as the project develops.
