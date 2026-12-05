Larkmoor Cooperative (fictional). Synthetic note.

# Lesson: transfer amounts misread in some regions

In May, support received 27 complaints that a transfer of 12,50 had been processed as 1250. All were from phones set to regional formats that use a comma as the decimal mark.

Cause: the entry field displayed values using the phone's regional format, but the code that built the request stripped everything except digits and the first period. For a user typing 12,50, the comma was dropped and the value became 1250 cents, in some builds 125. Phones with a period as decimal mark worked, so every test run on our dev phones passed.

Tried and failed: asking users to type a period (they did not), adding a confirmation text with the amount (users confirmed without reading), and a check for amounts over a limit (caught only the extreme cases).

What worked: the app now parses amounts with the number formatter for the phone's own locale and sends the server the amount as an integer in minor units with a currency code. The server rejects any value that has a decimal mark. We added test phones set to German, French and Swiss-German formats. Over the following three months no mismatch was reported.

Lesson: never parse a number typed by a person with the assumption of one regional format.
