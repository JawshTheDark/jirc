;-----------Anope User Services Version 1.0 by JY707--------
;This script was built voluntarily and by the demand of users on the
;Cyber-Earth IRC network and is for use with Anope IRC services.
;Please do no copy or edit any part of this script without permission.
;This script is available @ http://Cyber-Earth.com
;If you wish to contact me please visit me in #Cyber-Scripts @ irc.cyber-earth.com
;OR email President@Cyber-Earth.com
;Thank you for downloading this script and hope it is useful to you!

Menu Nicklist,channel {
  $iif($server != $null,Anope User Services)
  .- • • • IRC.CYBER-EARTH.COM • • • - :.server -m irc.cyber-earth.com
  .-
  .Advertise:.say Anope User Services Version 1.0 by JY707 can be downloaded from http://cyber-earth.com!
  .Visit Us:.say Visit us today at #Cyber-Scripts on the Cyber-Earth IRC Network!
  .-
  ;##########BotServ######################################
  .BotServ
  ..-
  ..Help:.msg BotServ HELP
  ..-
  ..List:.msg BotServ BOTLIST
  ..-
  ..Assign:.msg BotServ ASSIGN $$?="#YourChannel" $$?="Chosen Bot Name"
  ..Unassign:.msg BotServ UNASSIGN $$?="#YourChannel"
  ..-
  ..Set
  ...-
  ...Don't Kick Ops
  ....On:.msg BotServ SET $$?="#YourChannel" DONTKICKOPS ON
  ....Off:.msg BotServ SET $$?="#YourChannel" DONTKICKOPS OFF
  ...Don't Kick Voices
  ....On:.msg BotServ SET $$?="#YourChannel" DONTKICKVOICES ON
  ....Off:.msg BotServ SET $$?="#YourChannel" DONTKICKVOICES OFF
  ...-
  ...Greet
  ....On:.msg BotServ SET $$?="#YourChannel" GREET ON
  ....Off:.msg BotServ SET $$?="#YourChannel" GREET OFF
  ...Fantasy
  ....On:.msg BotServ SET $$?="#YourChannel" FANTASY ON
  ....Off:.msg BotServ SET $$?="#YourChannel" FANTASY OFF
  ...Symbiosis
  ....On:.msg BotServ SET $$?="#YourChannel" SYMBIOSIS ON
  ....Off:.msg BotServ SET $$?="#YourChannel" SYMBIOSIS ON
  ...-
  ..Kick
  ...-
  ...Bolds
  ....On:.msg BotServ KICK $$?="#YourChannel" BOLDS ON $$?="Set Number of Kicks Before Ban"
  ....Off:.msg BotServ KICK $$?="#YourChannel" BOLDS OFF
  ...Badwords
  ....On:.msg BotServ KICK $$?="#YourChannel" BADWORDS ON $$?="Set Number of Kicks Before Ban"
  ....Off:.msg BotServ KICK $$?="#YourChannel" BADWORDS OFF
  ...Caps
  ....On:.msg BotServ KICK $$?="#YourChannel" CAPS ON $$?="Set Number of Kicks Before Ban" $$?="Minimum amount of CAPS" $$?="Percentage of message as CAPS"
  ....Off:.msg BotServ KICK $$?="#YourChannel" CAPS OFF
  ...Colours
  ....On:.msg BotServ KICK $$?="#YourChannel" COLORS ON $$?="Set Number of Kicks Before Ban"
  ....Off:.msg BotServ KICK $$?="#YourChannel" COLORS OFF
  ...Flood
  ....On:.msg BotServ KICK $$?="#YourChannel" FLOOD ON $$?="Set Number of Kicks Before Ban" $$?="Number of Lines" $$?="Seconds"
  ....Off:.msg BotServ KICK $$?="#YourChannel" FLOOD OFF
  ...Repeat
  ....On:.msg BotServ KICK $$?="#YourChannel" REPEAT ON $$?="Set Number of Kicks Before Ban" $$?="Number of Repeats"
  ....Off:.msg BotServ KICK $$?="#YourChannel" REPEAT OFF
  ...Reverses
  ....On:.msg BotServ KICK $$?="#YourChannel" REVERSES ON $$?="Set Number of Kicks Before Ban"
  ....Off:.msg BotServ KICK $$?="#YourChannel" REVERSES OFF
  ...Underlines
  ....On:.msg BotServ KICK $$?="#YourChannel" UNDERLINES ON $$?="Set Number of Kicks Before Ban"
  ....Off:.msg BotServ KICK $$?="#YourChannel" UNDERLINES OFF
  ..Badwords
  ...List:.msg BotServ BADWORDS $$?="#YourChannel" LIST
  ...Add:.msg BotServ BADWORDS $$?="#YourChannel" ADD $$?="Word" $$?="Single / Start / End"
  ...Delete:.msg BotServ BADWORDS $$?="#YourChannel" DEL $$?="Word / Entry Number / List"
  ...Clear:.msg BotServ BADWORDS $$?="#YourChannel" CLEAR
  ..Info:.msg BotServ INFO $$?="#Channel or BotNick"
  ..-
  ..Say:.msg BotServ SAY $$?="#Channel" $$?="Text to Say"
  ..Act:.msg BotServ ACT $$?="#Channel" $$?="Action"
  ..-
  ;##########ChanServ#####################################
  .ChanServ
  ..-
  ..Help:.msg ChanServ HELP
  ..-
  ..Register:.msg ChanServ REGISTER $$?="#Channel" $$?="Password" $$?="Channel Description"
  ..Identify:.msg ChanServ IDENTIFY $$?="#YourChannel" $$?="Channel Password"
  ..Set
  ...Founder:.msg ChanServ SET $$?="#Channel" FOUNDER $$?="Nickname"
  ...Successor:.msg ChanServ SET $$?="#Channel" SUCCESSOR $$?="Nickname"
  ...Description:.msg ChanServ SET $$?="#Channel" DESC $$?="Channel Description"
  ...URL:.msg ChanServ SET $$?="#Channel" URL $$?="URL"
  ...Email Address:.msg ChanServ SET $$?="#Channel" EMAIL $$?="Email Address"
  ...Entry Message:.msg ChanServ SET $$?="#Channel" ENTRYMSG $$?="Entry Message"
  ...Ban Type
  ....*!user@host:.msg ChanServ SET $$?="#Channel" BANTYPE 0
  ....*!*user@host:.msg ChanServ SET $$?="#Channel" BANTYPE 1
  ....*!*@host:.msg ChanServ SET $$?="#Channel" BANTYPE 2
  ....*!*user@*.domain:.msg ChanServ SET $$?="#Channel" BANTYPE 3
  ...Mode Lock:.msg ChanServ SET $$?="#Channel" MLOCK $$?="Modes (Remember to prefix modes on/off with +/-)"
  ...Keep Topic
  ....On:.msg ChanServ SET $$?="#Channel" KEEPTOPIC ON
  ....Off:.msg ChanServ SET $$?="#Channel" KEEPTOPIC OFF
  ...Op Notice
  ....On:.msg ChanServ SET $$?="#Channel" OPNOTICE ON
  ....Off:.msg ChanServ SET $$?="#Channel" OPNOTICE OFF
  ...Peace
  ....On:.msg ChanServ SET $$?="#Channel" PEACE ON
  ....Off:.msg ChanServ SET $$?="#Channel" PEACE OFF
  ...Private
  ....On:.msg ChanServ SET $$?="#Channel" PRIVATE ON
  ....Off:.msg ChanServ SET $$?="#Channel" PRIVATE OFF
  ...Restricted
  ....On:.msg ChanServ SET $$?="#Channel" RESTRICTED ON
  ....Off:.msg ChanServ SET $$?="#Channel" RESTRICTED ON
  ...Secure
  ....On:.msg ChanServ SET $$?="#Channel" SECURE ON
  ....Off:.msg ChanServ SET $$?="#Channel" SECURE OFF
  ...Secure OPs
  ....On:.msg ChanServ SET $$?="#Channel" SECUREOPS ON
  ....Off:.msg ChanServ SET $$?="#Channel" SECUREOPS OFF
  ...Secure Founder
  ....On:.msg ChanServ SET $$?="#Channel" SECUREFOUNDER ON
  ....Off:.msg ChanServ SET $$?="#Channel" SECUREFOUNDER OFF
  ...Sign Kick
  ....On:.msg ChanServ SET $$?="#Channel" SIGNKICK ON
  ....Off:.msg ChanServ SET $$?="#Channel" SIGNKICK OFF
  ....Level:.msg ChanServ SET $$?="#Channel" SIGNKICK LEVEL
  ...Topic Lock
  ....On:.msg ChanServ SET $$?="#Channel" TOPICLOCK ON
  ....Off:.msg ChanServ SET $$?="#Channel" TOPICLOCK OFF
  ...XOP
  ....On:.msg ChanServ SET $$?="#Channel" XOP ON
  ....Off:.msg ChanServ SET $$?="#Channel" XOP OFF
  ..-
  ..XOP(Default Disabled)
  ...SOP
  ....List:.msg ChanServ SOP $$?="#Channel" LIST
  ....Add:.msg ChanServ SOP $$?="#Channel" ADD $$?="Nickname"
  ....Delete:.msg ChanServ SOP $$?="#Channel" DEL $$?="Nickname / Entry Number / List"
  ....Clear:.msg ChanServ SOP $$?="#Channel" CLEAR
  ...AOP
  ....List:.msg ChanServ AOP $$?="#Channel" LIST
  ....Add:.msg ChanServ AOP $$?="#Channel" ADD $$?="Nickname"
  ....Delete:.msg ChanServ AOP $$?="#Channel" DEL $$?="Nickname / Entry Number / List"
  ....Clear:.msg ChanServ AOP $$?="#Channel" CLEAR
  ...HOP
  ....List:.msg ChanServ HOP $$?="#Channel" LIST
  ....Add:.msg ChanServ HOP $$?="#Channel" ADD $$?="Nickname"
  ....Delete:.msg ChanServ HOP $$?="#Channel" DEL $$?="Nickname / Entry Number / List"
  ....Clear:.msg ChanServ HOP $$?="#Channel" CLEAR
  ...VOP
  ....List:.msg ChanServ VOP $$?="#Channel" LIST
  ....Add:.msg ChanServ VOP $$?="#Channel" ADD $$?="Nickname"
  ....Delete:.msg ChanServ VOP $$?="#Channel" DEL $$?="Nickname / Entry Number / List"
  ....Clear:.msg ChanServ VOP $$?="#Channel" CLEAR
  ..Access
  ...List:.msg ChanServ ACCESS $$?="#Channel" LIST
  ...Add:.msg ChanServ ACCESS $$?="#Channel" ADD $$?="Nickname"
  ...Delete:.msg ChanServ ACCESS $$?="#Channel" DEL $$?="Nickname / Entry Number / List"
  ...Clear:.msg ChanServ ACCESS $$?="#Channel" CLEAR
  ..Levels
  ...List:.msg ChanServ LEVELS $$?="#Channel" LIST
  ...Set
  ....AutoDeop:.msg ChanServ LEVELS $$?="#Channel" SET AUTODEOP
  ....AutoHalfop:.msg ChanServ LEVELS $$?="#Channel" SET AUTOHALFOP
  ....AutoOp:.msg ChanServ LEVELS $$?="#Channel" SET AUTOOP
  ....AutoProtect:.msg ChanServ LEVELS $$?="#Channel" SET AUTOPROTECT
  ....AutoVoice:.msg ChanServ LEVELS $$?="#Channel" SET AUTOVOICE
  ....NoJoin:.msg ChanServ LEVELS $$?="#Channel" SET NOJOIN
  ....SignKick:.msg ChanServ LEVELS $$?="#Channel" SET SIGNKICK
  ....Acc-List:.msg ChanServ LEVELS $$?="#Channel" SET ACC-LIST
  ....Acc-Change:.msg ChanServ LEVELS $$?="#Channel" SET ACC-CHANGE
  ....AKick:.msg ChanServ LEVELS $$?="#Channel" SET AKICK
  ....Set:.msg ChanServ LEVELS $$?="#Channel" SET SET
  ....Ban:.msg ChanServ LEVELS $$?="#Channel" SET BAN
  ....BanMe:.msg ChanServ LEVELS $$?="#Channel" SET BANME
  ....Clear:.msg ChanServ LEVELS $$?="#Channel" SET CLEAR
  ....GetKey:.msg ChanServ LEVELS $$?="#Channel" SET GETKEY
  ....Halfop:.msg ChanServ LEVELS $$?="#Channel" SET HALFOP
  ....HalfopMe:.msg ChanServ LEVELS $$?="#Channel" SET HALFOPME
  ....Info:.msg ChanServ LEVELS $$?="#Channel" SET INFO
  ....Kick:.msg ChanServ LEVELS $$?="#Channel" SET KICK
  ....KickMe:.msg ChanServ LEVELS $$?="#Channel" SET KICKME
  ....Invite:.msg ChanServ LEVELS $$?="#Channel" SET INVITE
  ....OpDeop:.msg ChanServ LEVELS $$?="#Channel" SET OPDEOP
  ....OpDeopMe:.msg ChanServ LEVELS $$?="#Channel" SET OPDEOPME
  ....Protect:.msg ChanServ LEVELS $$?="#Channel" SET PROTECT
  ....ProtectMe:.msg ChanServ LEVELS $$?="#Channel" SET PROTECTME
  ....Topic:.msg ChanServ LEVELS $$?="#Channel" SET TOPIC
  ....UnBan:.msg ChanServ LEVELS $$?="#Channel" SET UNBAN
  ....Voice:.msg ChanServ LEVELS $$?="#Channel" SET VOICE
  ....VoiceMe:.msg ChanServ LEVELS $$?="#Channel" SET VOICEME
  ....Memo:.msg ChanServ LEVELS $$?="#Channel" SET MEMO
  ....Assign:.msg ChanServ LEVELS $$?="#Channel" SET ASSIGN
  ....Badwords:.msg ChanServ LEVELS $$?="#Channel" SET BADWORDS
  ....Fantasia:.msg ChanServ LEVELS $$?="#Channel" SET FANTASIA
  ....Greet:.msg ChanServ LEVELS $$?="#Channel" SET GREET
  ....NoKick:.msg ChanServ LEVELS $$?="#Channel" SET NOKICK
  ....Say:.msg ChanServ LEVELS $$?="#Channel" SET SAY
  ...Disbale
  ....AutoDeop:.msg ChanServ LEVELS $$?="#Channel" DISABLE AUTODEOP
  ....AutoHalfop:.msg ChanServ LEVELS $$?="#Channel" DISABLE AUTOHALFOP
  ....AutoOp:.msg ChanServ LEVELS $$?="#Channel" DISABLE AUTOOP
  ....AutoProtect:.msg ChanServ LEVELS $$?="#Channel" DISABLE AUTOPROTECT
  ....AutoVoice:.msg ChanServ LEVELS $$?="#Channel" DISABLE AUTOVOICE
  ....NoJoin:.msg ChanServ LEVELS $$?="#Channel" DISABLE NOJOIN
  ....SignKick:.msg ChanServ LEVELS $$?="#Channel" DISABLE SIGNKICK
  ....Acc-List:.msg ChanServ LEVELS $$?="#Channel" DISABLE ACC-LIST
  ....Acc-Change:.msg ChanServ LEVELS $$?="#Channel" DISABLE ACC-CHANGE
  ....AKick:.msg ChanServ LEVELS $$?="#Channel" DISABLE AKICK
  ....Set:.msg ChanServ LEVELS $$?="#Channel" DISABLE SET
  ....Ban:.msg ChanServ LEVELS $$?="#Channel" DISABLE BAN
  ....BanMe:.msg ChanServ LEVELS $$?="#Channel" DISABLE BANME
  ....Clear:.msg ChanServ LEVELS $$?="#Channel" DISABLE CLEAR
  ....GetKey:.msg ChanServ LEVELS $$?="#Channel" DISABLE GETKEY
  ....Halfop:.msg ChanServ LEVELS $$?="#Channel" DISABLE HALFOP
  ....HalfopMe:.msg ChanServ LEVELS $$?="#Channel" DISABLE HALFOPME
  ....Info:.msg ChanServ LEVELS $$?="#Channel" DISABLE INFO
  ....Kick:.msg ChanServ LEVELS $$?="#Channel" DISABLE KICK
  ....KickMe:.msg ChanServ LEVELS $$?="#Channel" DISABLE KICKME
  ....Invite:.msg ChanServ LEVELS $$?="#Channel" DISABLE INVITE
  ....OpDeop:.msg ChanServ LEVELS $$?="#Channel" DISABLE OPDEOP
  ....OpDeopMe:.msg ChanServ LEVELS $$?="#Channel" DISABLE OPDEOPME
  ....Protect:.msg ChanServ LEVELS $$?="#Channel" DISABLE PROTECT
  ....ProtectMe:.msg ChanServ LEVELS $$?="#Channel" DISABLE PROTECTME
  ....Topic:.msg ChanServ LEVELS $$?="#Channel" DISABLE TOPIC
  ....UnBan:.msg ChanServ LEVELS $$?="#Channel" DISABLE UNBAN
  ....Voice:.msg ChanServ LEVELS $$?="#Channel" DISABLE VOICE
  ....VoiceMe:.msg ChanServ LEVELS $$?="#Channel" DISABLE VOICEME
  ....Memo:.msg ChanServ LEVELS $$?="#Channel" DISABLE MEMO
  ....Assign:.msg ChanServ LEVELS $$?="#Channel" DISABLE ASSIGN
  ....Badwords:.msg ChanServ LEVELS $$?="#Channel" DISABLE BADWORDS
  ....Fantasia:.msg ChanServ LEVELS $$?="#Channel" DISABLE FANTASIA
  ....Greet:.msg ChanServ LEVELS $$?="#Channel" DISABLE GREET
  ....NoKick:.msg ChanServ LEVELS $$?="#Channel" DISABLE NOKICK
  ....Say:.msg ChanServ LEVELS $$?="#Channel" DISABLE SAY
  ...Reset:.msg ChanServ LEVELS $$?="#Channel" RESET
  ..-
  ..OP Control
  ...-
  ...Owner:.msg ChanServ OWNER $$?="#Channel"
  ...Deowner:.msg ChanServ DEOWNER $$?="#Channel"
  ...-
  ...Protect:.msg ChanServ PROTECT $$?="#Channel" $$?="Nickname"
  ...Deprotect:.msg ChanServ PROTECT $$?="#Channel" $$?="Nickname"
  ...-
  ...Op:.msg ChanServ OP $$?="#Channel" $$?="Nickname"
  ...Deop:.msg ChanServ DEOP $$?="#Channel" $$?="Nickname"
  ...-
  ...Halfop:.msg ChanServ HALFOP $$?="#Channel" $$?="Nickname"
  ...Dehalfop:.msg ChanServ DEHALFOP $$?="#Channel" $$?="Nickname"
  ...-
  ...Voice:.msg ChanServ VOICE $$?="#Channel" $$?="Nickname"
  ...Devoice:.msg ChanServ DEVOICE $$?="#Channel" $$?="Nickname"
  ...-
  ...Kick:.msg ChanServ KICK $$?="#Channel" $$?="Nickname" $$?="Reason"
  ...Akick
  ....List:.msg ChanServ AKICK $$?="#Channel" LIST
  ....Add:.msg ChanServ AKICK $$?="#Channel" $$?="Mask" $$?="Reason"
  ....Stick:.msg ChanServ AKICK $$?="#Channel" $$?="Mask"
  ....Unstick:.msg ChanServ AKICK $$?="#Channel" $$?="Mask"
  ....Delete:.msg ChanServ AKICK $$?="#Channel" DEL $$?="Mask"
  ....View:.msg ChanServ AKICK $$?="#Channel" VIEW
  ....Enforce:.msg ChanServ AKICK $$?="#Channel" ENFORCE
  ....Clear:.msg ChanServ AKICK $$?="#Channel" CLEAR
  ...-
  ...Ban:.msg ChanServ BAN $$?="#Channel" $$?="Nickname" $$?="Reason"
  ...Unban:.msg ChanServ UNBAN $$?="#Channel"
  ...-
  ...Clear
  ....Modes:.msg ChanServ CLEAR $$?="#Channel" MODES
  ....Bans:.msg ChanServ CLEAR $$?="#Channel" BANS
  ....Excepts:.msg ChanServ CLEAR $$?="#Channel"EXCEPTS 
  ....Ops:.msg ChanServ CLEAR $$?="#Channel" OPS
  ....Halfops:.msg ChanServ CLEAR $$?="#Channel" HOPS
  ....Voices:.msg ChanServ CLEAR $$?="#Channel" VOICES
  ....Users:.msg ChanServ CLEAR $$?="#Channel" USERS
  ...-
  ..Invite:.msg ChanServ INVITE $$?="#Channel"
  ..List:.msg ChanServ LIST $$?="Pattern (you may put a space after and write FORBIDDEN, SUSPENDED OR NOEXPIRE)"
  ..-
  ..Topic:.msg ChanServ TOPIC $$?="#Channel" $$?="Topic"
  ..Appendtopic:.msg ChanServ APPENDTOPPIC $$?="#Channel" $$?="Additional Topic Text"
  ..Enforce:.msg ChanServ ENFORCE $$?="#Channel" $$?="Channel Modes or SET Options (if you click cancel all SET options will be enforced)"
  ..-
  ..Sendpass:.msg ChanServ SENDPASS $$?="#Channel"
  ..-
  ..Info:.msg ChanServ INFO $$?="#Channel"
  ..Info All:.msg ChanServ INFO $$?="#Channel" ALL
  ..-
  ..Logout:.msg ChanServ LOGOUT $$?="#Channel"
  ...-
  ..-
  ..Drop:.msg ChanServ DROP $$?="#Channel" $$?="Password (non-admins only)"
  ..-
  ;##########HelpServ#####################################
  .HelpServ
  ..-
  ..Help:.msg HelpServ HELP
  ..-
  ;##########HostServ#####################################
  .HostServ
  ..-
  ..Help:.msg HostServ HELP
  ..-
  ..On:.msg HostServ ON
  ..Off:.msg HostServ OFF
  ..Group:.msg HostServ GROUP
  ..-
  ..Request:.msg HostServ REQUEST $$?="Host"
  ..-
  ;##########MemoServ#####################################
  .MemoServ
  ..-
  ..Help:.msg MemoServ HELP
  ..-
  ..Send:.msg MemoServ SEND $$?="Nickname or #Channel" $$?="Memo Text"
  ..Cancel:.msg MemoServ CANCEL $$?="Nickname or #Channel"
  ..-
  ..List
  ...All:.msg MemoServ LIST
  ...New:.msg MemoServ LIST NEW
  ...Channel:.msg MemoServ LIST $$?="#Channel"
  ...Channel New:.msg MemoServ LIST $$?="#Channel" NEW
  ..Check:.msg MemoServ CHECK $$?="Nickname"
  ..-
  ..Read
  ...Memo:.msg MemoServ READ $$?="Memo Number"
  ...Last:.msg MemoServ READ LAST
  ...New:.msg MemoServ READ NEW
  ...Channel:.msg MemoServ READ $$?="#Channel" $$?="Memo Number"
  ...Channel Last:.msg MemoServ READ $$?="#Channel" LAST
  ...Channel New:.msg MemoServ READ $$?="#Channel" NEW
  ..-
  ..Delete
  ...Memo:.msg MemoServ DEL $$?="Memo Number"
  ...Last:.msg MemoServ DEL LAST
  ...All:.msg MemoServ DEL ALL
  ...Channel:.msg MemoServ DEL $$?="#Channel" $$?="Memo Number"
  ...Channel Last:.msg MemoServ DEL $$?="#Channel" LAST
  ...Channel All:.msg MemoServ DEL $$?="#Channel" ALL
  ..-
  ..Set
  ...Notify
  ....On:.msg MemoServ SET NOTIFY ON
  ....Logon:.msg MemoServ SET NOTIFY LOGON
  ....New:.msg MemoServ SET NOTIFY NEW
  ....Off:.msg MemoServ SET NOTIFY OFF
  ...Limit
  ....You
  .....On:.msg MemoServ SET LIMIT $$?="Limit"
  .....On Hard:.msg MemoServ SET LIMIT $$?="Limit" HARD
  .....Off:.msg MemoServ SET LIMIT NONE
  ....Channel
  .....On:.msg MemoServ SET LIMIT $$?="#Channel" $$?="Limit"
  .....On Hard:.msg MemoServ SET LIMIT $$?="#Channel" $$?="Limit" HARD
  .....Off:.msg MemoServ SET LIMIT $$?="#Channel" NONE
  ..-
  ..Info
  ...Nick:.msg MemoServ INFO
  ...Channel:.msg MemoServ INFO $$?="#Channel"
  ..-
  ;##########NickServ#####################################
  .NickServ
  ..Help:.msg NickServ HELP
  ..-
  ..Register:.msg NickServ REGISTER $$?="Password" $$?="Email Address"
  ..Identify:.msg NickServ IDENTIFY $$?="Password"
  ..-
  ..Group:.msg NickServ GROUP $$?="Target Nickname" $$?="Password"
  ..Group List:.msg NickServ GLIST
  ..-
  ..Access
  ...List:.msg NickServ ACCESS LIST
  ...Add:.msg NickServ ACCESS ADD $$?="Mask"
  ...Delete:.msg NickServ ACCESS DEL $$?="Mask"
  ..-
  ..Set
  ...-
  ...Display:.msg NickServ SET DISPLAY $$?="Grouped Nickname"
  ...Password:.msg NickServ SET PASSWORD $$?="New Password"
  ...Language
  ....-
  ....English:.msg NickServ SET LANGUAGE 1
  ....Français (French):.msg NickServ SET LANGUAGE 2
  ....Deutsch (German):.msg NickServ SET LANGUAGE 3
  ....Italiano (Italian):.msg NickServ SET LANGUAGE 4
  ....Português (Portuguese):.msg NickServ SET LANGUAGE 5
  ....Español (Spanish):.msg NickServ SET LANGUAGE 6
  ....Türkçe (Turkish):.msg NickServ SET LANGUAGE 7
  ....Catala (Catalan):.msg NickServ SET LANGUAGE 8
  ....ÅëëçíéêÜ (Greek):.msg NickServ SET LANGUAGE 9
  ....Nederlands (Dutch):.msg NickServ SET LANGUAGE 10
  ....Ðóññêèé (Russian):.msg NickServ SET LANGUAGE 11
  ....Magyar (Hungarian):.msg NickServ SET LANGUAGE 12
  ....Polski (Polish):.msg NickServ SET LANGUAGE 13
  ....-
  ...URL:.msg NickServ SET URL $$?="URL Address"
  ...Email:.msg NickServ SET EMAIL $$?="Email Address"
  ...ICQ:.msg NickServ SET ICQ $$?="ICQ Number"
  ...Greet:.msg NickServ SET GREET $$?="Greet Message"
  ...Kill
  ....-
  ....On:.msg NickServ SET KILL ON
  ....Quick:.msg NickServ SET KILL QUICK
  ....Immed:.msg NickServ SET KILL IMMED
  ....Off:.msg NickServ SET KILL OFF
  ....-
  ...Secure
  ....-
  ....On:.msg NickServ SET SECURE ON
  ....Off:.msg NickServ SET SECURE OFF
  ....-
  ...Private
  ....-
  ....On:.msg NickServ SET PRIVATE ON
  ....Off:.msg NickServ SET PRIVATE OFF
  ....-
  ...Hide
  ....-
  ....Email
  .....-
  .....On:.msg NickServ SET HIDE EMAIL ON
  .....Off:.msg NickServ SET HIDE EMAIL OFF
  .....-
  ....Status
  .....-
  .....On:.msg NickServ SET HIDE STATUS ON
  .....Off:.msg NickServ SET HIDE STATUS OFF
  .....-
  ....Usermask
  .....-
  .....On:.msg NickServ SET HIDE USERMASK ON
  .....Off:.msg NickServ SET HIDE USERMASK OFF
  .....-
  ....Quit
  .....-
  .....On:.msg NickServ SET HIDE QUIT ON
  .....Off:.msg NickServ SET HIDE QUIT OFF
  .....-
  ....-
  ...Message Type
  ....-
  ....Message:.msg NickServ SET MSG ON
  ....Notice:.msg NickServ SET MSG OFF
  ....-
  ...Auto Op
  ....-
  ....On:.msg NickServ SET AUTOOP ON
  ....Off:.msg NickServ SET AUTOOP OFF
  ....-
  ...-
  ..-
  ..Ghost:.msg NickServ GHOST $$?="Nickname" $$?="Password"
  ..Recover:.msg NickServ RECOVER $$?="Nickname" $$?="Password"
  ..Release:.msg NickServ RELEASE $$?="Nickname" $$?="Password"
  ..-
  ..SendPass:.msg NickServ SENDPASS $$?="Nickname"
  ..-
  ..Info
  ...-
  ...Info:.msg NickServ INFO $$?="Nickname"
  ...All Info:.msg NickServ INFO $$?="Nickname" ALL
  ...-
  ..Alist
  ...-
  ...All:.msg NickServ ALIST $$?="Nickname"
  ...Founder:.msg NickServ ALIST $$?="Nickname" 9999
  ...Level 10:.msg NickServ ALIST $$?="Nickname" 10
  ...Level 5:.msg NickServ ALIST $$?="Nickname" 5
  ...Level 4:.msg NickServ ALIST $$?="Nickname" 4
  ...Level 3:.msg NickServ ALIST $$?="Nickname" 3
  ...-
  ..List
  ...-
  ...All:.msg NickServ LIST *
  ...Mask:.msg NickServ LIST $$?="Pattern"
  ...-
  ..Status:.msg NickServ STATUS $$?="Nickname"
  ..Update:.msg NickServ UPDATE
  ..-
  ..Logout:.msg NickServ LOGOUT
  ..-
  ..Drop:.msg NickServ DROP
  ..-
}