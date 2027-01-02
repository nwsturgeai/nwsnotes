# Sending notes from your own apps

Apps and scripts you write yourself can add notes to your notebook: an Outlook macro that saves an email as a note, a script that notes when a backup fails, or an Office add-in. They send each note to nwsnotes over the internet, with a **token** that says it's from you.

## Making a token

1. Go to **Settings**, then **Connected apps**.
2. Type a name for the app that will use it, such as *Outlook macro*, and press **Make token**.
3. The token appears, starting with `nws_`. Press **Copy** and put it into your app straight away: it's shown only this once.

Make a separate token for each app, so you can stop one without stopping the others. Settings lists your tokens by name, with the last 4 characters of each and when it was last used. **Delete** stops that token working at once.

Anyone who has one of your tokens can add notes to your notebook (but can't read, change or delete them). Keep tokens out of anything you share, and delete one if you think someone else has seen it.

## Sending a note

Send an HTTP **POST** to `https://nwsnotes.com/api/ingest`, with these two headers:

- `Authorization: Bearer nws_...` (your token)
- `Content-Type: application/json`

The body is the note, as JSON:

```json
{
  "title": "Call the garage",
  "details": "They said the part arrives Thursday.\nAsk about the tyres too.",
  "tab": "Home",
  "tags": ["Urgent"],
  "due": "tomorrow 3pm",
  "clientId": "garage-2027-01-04",
  "notify": true
}
```

Only `title` is needed: everything else can be left out.

| Field | What it does |
|---|---|
| `title` | The note's title. Left out, the first line of the details is used. Over 500 characters, it's cut short. |
| `details` | Makes it a long note, with these details. Over 10,000 characters, they're cut short. |
| `long` | `true` makes a long note even with no details. |
| `tab` | A tab's name (or spoken name): the note gets that tab's tags, just as when you add a note in that tab. |
| `tags` | A list of tag names, such as `["Work", "Ideas"]`. If two categories have a tag with the same name, say which: `"Area: Work"`. |
| `due` | When it's due: a date and time such as `2027-01-05T15:00:00Z` (or with your time zone, `2027-01-05T15:00:00+01:00`), or words such as `tomorrow 3pm` or `Friday`, as in text messages. |
| `clientId` | Any text that's the same each time the same note is sent, such as an email's ID. Sending it again adds nothing, so a retry after a lost answer doesn't make a second note. |
| `notify` | `true` sends a notification to your devices that have reminders turned on. |

Like any new note, it starts as New. The History says which token added it, e.g. *Added "Call the garage" from "Outlook macro"*.

### The answer

When the note is added, the answer is **201** with the note's details:

```json
{ "id": 812, "title": "Call the garage", "long": true, "tab": "Home", "tags": ["Area: Home", "Priority: Urgent"], "cut": false, "created": true }
```

If the same `clientId` was sent before, the answer is **200** with `"created": false`, and nothing new is added.

If something's wrong, the answer says why in `error`, e.g. `{ "error": "No tab called \"Garden\". Your tabs are: All, Work, Home." }`:

| Status | Meaning |
|---|---|
| 400 | Something in the note isn't right: an unknown tab or tag, say. |
| 401 | The token is missing, mistyped or deleted. |
| 403 | Your account is turned off. |
| 429 | More than 60 notes in a minute with one token. Wait the number of seconds in the `Retry-After` header. |

### Checking a token

A **GET** to the same address, with the token, answers with the token's name, whose notebook it adds to, and the tab and tag names you can use. It's a quick way to check your app is set up right.

## An Outlook macro (classic Outlook for Windows)

This macro adds the email you've selected as a long note in your Work tab. In Outlook, press **Alt+F11**, choose **Insert → Module**, and paste it in.

```vb
Sub SendSelectedEmailToNwsnotes()
    Dim mail As Outlook.MailItem
    Set mail = Application.ActiveExplorer.Selection.Item(1)

    Dim body As String
    body = "{""title"":""" & JsonEscape(mail.Subject) & """," & _
           """details"":""" & JsonEscape(Left(mail.Body, 10000)) & """," & _
           """tab"":""Work""," & _
           """clientId"":""" & JsonEscape(mail.EntryID) & """}"

    Dim http As Object
    Set http = CreateObject("WinHttp.WinHttpRequest.5.1")
    http.Open "POST", "https://nwsnotes.com/api/ingest", False
    http.SetRequestHeader "Content-Type", "application/json; charset=utf-8"
    http.SetRequestHeader "Authorization", "Bearer " & GetSetting("nwsnotes", "api", "token")
    http.Send body

    If http.Status <> 200 And http.Status <> 201 Then
        MsgBox "nwsnotes said " & http.Status & ": " & http.ResponseText
    End If
End Sub

Function JsonEscape(ByVal s As String) As String
    Dim i As Long, c As String, code As Long, out As String
    For i = 1 To Len(s)
        c = Mid$(s, i, 1)
        code = AscW(c) And &HFFFF&
        Select Case code
            Case 34: out = out & "\"""
            Case 92: out = out & "\\"
            Case 10: out = out & "\n"
            Case 13: out = out & "\r"
            Case 9:  out = out & "\t"
            Case Is < 32, Is > 126: out = out & "\u" & Right$("000" & LCase$(Hex$(code)), 4)
            Case Else: out = out & c
        End Select
    Next
    JsonEscape = out
End Function
```

The token isn't written into the macro: `GetSetting` reads it from your Windows settings. To save it there, once, press **Ctrl+G** in the macro editor and run this in the Immediate window, with your own token:

```vb
SaveSetting "nwsnotes", "api", "token", "nws_..."
```

Outlook only runs macros you allow. The simplest way is to sign your own: make a certificate with **SelfCert** (it comes with Office), sign the macro with it under **Tools → Digital Signature**, and set **File → Options → Trust Center → Macro Settings** to allow signed macros.

To run the macro with one click, add it to the ribbon or the Quick Access Toolbar (**File → Options → Customize Ribbon**, then choose **Macros**).

## PowerShell

```powershell
$note = @{ title = "Backup failed"; details = (Get-Content C:\backup\log.txt -Raw); tab = "Work"; notify = $true }
Invoke-RestMethod -Method Post -Uri https://nwsnotes.com/api/ingest `
  -Headers @{ Authorization = "Bearer $env:NWSNOTES_TOKEN" } `
  -ContentType "application/json; charset=utf-8" `
  -Body ([Text.Encoding]::UTF8.GetBytes(($note | ConvertTo-Json)))
```

## From a web page or an Office add-in

New Outlook and Outlook on the web don't run macros. There, an Office add-in (written in JavaScript) can send notes instead. nwsnotes accepts notes from pages on any website, since the token is the only thing that says who's sending:

```js
const response = await fetch("https://nwsnotes.com/api/ingest", {
  method: "POST",
  headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
  body: JSON.stringify({ title: subject, details: text, tab: "Work" }),
});
if (!response.ok) throw new Error((await response.json()).error);
```

An add-in keeps its token where only it can read it, such as the add-in's own settings (`Office.context.roamingSettings`), rather than in its code.
