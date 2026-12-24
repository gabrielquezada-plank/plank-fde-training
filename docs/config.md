# Configuration

What a deployment does lives in files the code reads at start, not in code.

## The files, and the order they're read

1. **`content/defaults.json`:** the product's defaults, which are every task's routes and
   how long a cached page is kept.
2. **`content/customers/<CUSTOMER>.json`:** the customer: its name, its assistant, its
   teams, where documents are filed, and `settings` that override the defaults field by
   field.
3. **The environment:** `CUSTOMER` names the customer's file, and `ROUTES` puts a route
   first among a task's routes. `resolve` in `src/lib/settings.ts` holds this order;
   [`routing.md`](routing.md) has the details.
4. **`content/rules.rules`:** the product's rules, which name no team.
5. **`content/customers/<CUSTOMER>.rules`:** the customer's rules, read after the product's.
   This file is optional.

Every file is parsed at start. A wrong file stops the app with the file, then the field or
the line and column.

## The rules language

A rule cleans a record before the model reads it. It runs on a ticket, a contact or an
invoice, its conditions must all hold, and its actions change fields. Rules run in order,
and each rule sees the record as the rules before it left it. `applyRules` in
`src/lib/rules.ts` runs them, and every change is kept in the row's `applied`.

The rules are written in a small language rather than JSON, so they read well in a diff
and a model can write one line. One grammar checks a person's line and a model's:

- **`parseRules`** in `src/lib/rule-language.ts` turns a file into the rule objects the
  engine runs. A typo fails with its line and column.
- **`printRules`** writes a table back as the language. What it prints parses back to the
  same table.
- **The grammar checks the form; the schema in `rules.ts` checks the meaning:** every id
  is unique across the product's and the customer's files, every routed team is the
  customer's, every pattern is a valid regular expression, and the product's rules set
  no team.

### The grammar (EBNF)

Words in quotes are terminals. `ident` and `string` are lexical, so their characters are
matched exactly. The rest are syntactic: spaces, line breaks and comments may come between
their parts.

```ebnf
file       = { rule } ;
rule       = "rule" ident "on" kind when do ;
when       = "when" condition { "and" condition } ;
do         = "do" action { "and" action } ;

condition  = ident "matches" string
           | ident "missing"
           | ident "over" number ;

action     = "set" ident string
           | "normalize" ident
           | "derive" "company" "from" "email"
           | "flag" ident ;

kind       = "ticket" | "contact" | "invoice" ;

ident      = lower { lower | digit | "-" | "_" } ;   (* not a keyword *)
keyword    = "rule" | "on" | "when" | "do" | "and" | "matches" | "missing"
           | "over" | "set" | "normalize" | "derive" | "flag" | "from" ;
string     = '"' { char } '"' ;
char       = "\" any | any - ( '"' | newline ) ;
number     = digit { digit } [ "." digit { digit } ] ;
comment    = "#" { any - newline } ;
```

- **A keyword is a whole word.** `on` is a keyword, but `online` is a name. A keyword can't
  be a name: `rule do on ticket` fails.
- **Inside a string,** `\"` is a quote and `\\` is a backslash. Any other escape keeps its
  backslash, so `"\d"` is the pattern `\d`. The printer escapes every quote and backslash,
  so it writes `"\\d"`, which parses to the same `\d`.

### Each production, by example

```text
# A comment runs to the end of its line.

# rule <id> on <kind> when <conditions> do <actions>
rule phone-e164 on contact
  when phone matches "(\d\D*){7,}"     # a field matches a regular expression
  do normalize phone                   # the phone becomes E.164

rule company-from-email on contact
  when company missing                 # a field is null, undefined or empty
   and email matches "@[^@]+\.[a-z]+$" # "and" joins conditions
  do derive company from email         # a company named after the domain

rule invoice-over-5000 on invoice
  when total over 5000                 # a number greater than 5000
  do flag total                        # wait for a person; changes no field

rule route-finance on ticket
  when team missing and title matches "\b(invoices?|refunds?)\b"
  do set team "finance"                # sets a field to a value
```

A rule may span as many lines as it likes. The files keep one rule to a block: the first
line names it, then a `when` line and a `do` line.

## Adding a rule

1. Write it in `content/rules.rules` if it names no team, or in the customer's `.rules`
   file if it routes to one of its teams.
2. Run `pnpm test src/lib/rule-language src/lib/rules`. The files are parsed there, as
   they are at start.
3. Start the app. A typo stops it with the file, the line and the column.
