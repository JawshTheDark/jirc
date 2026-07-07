;############################### Menus and Settings ###################################
menu status,menubar {
  -
  File Server
  .Help : fshelp
  .Fserve Settings : fsconfig
  .Top Downloads : top
}
menu channel {
  -
  File Server
  .Help : fshelp
  .Fserve Settings : fsconfig
  .Top Downloads : top
  .Advertise Fserve
  ..Activate Ad : {
    if $group(#fserve) == off { echo -a  $+ %fs.c1 Error: $+ %fs.c2 Fserve is not active, please press $+ %fs.c1 F4 $+ %fs.c2 if you wish to activate it | halt }
    set %.t fs $+ #
    if $timer(%.t) != $null { echo %fs.c2 -a Advertisement already running in: $+ %fs.c1 # | halt } 
    ad # | .timer $+ fs $+ # 0 %fs.adtime ad # | echo %fs.c2 -a Advertisement activated in $+ %fs.c1 #
  }
  ..Deactivate Ad : .timer $+ fs $+ # off | echo %fs.c2 -a Advertisement stopped in $+ %fs.c1 # | halt
  ..Information:echo %fs.c1 -a Channel Ad: $+ %fs.c2 This will run a timed advertisement for your fserve in any channel from which this is activated, advertisements will run in4 $duration(%fs.adtime)  $+ %fs.c2 intervals.
  .Random File Offer
  ..Activate Offer : {
    set %_offer.directory $$?="What directory would you like to offer from?"
    :back
    if ($exists(%_offer.directory)) { set %_offer.chan # } | else { set %_offer.directory $$?="Invalid directory, please reenter" | goto back }
    set %.time $$?="How many seconds between each new file?"
    .enable #offer | free
    if (%.tfiles != $null) { .timer $+ fsoffer 0 %.time free }
  }
  ..Deactivate Offer : .disable #offer | .timerfsoffer off | echo %fs.c2 -a Deactivated free file offer to $+ %fs.c1 %_offer.chan | unset %_offer.chan | halt
  ..Information : echo %fs.c1 -a File offer: $+ %fs.c2 This will pick a random file from the directory you specify and offer it to the channel for free 4Note: $+ %fs.c2 You may only offer to one channel at any given time.
  -
}
menu query {
  -
  File Server
  .Help : fshelp
  .Info Center : info $1
  .Credits
  ..Status : say  $+ %fs.c2 $$1 has $+ %fs.c1 $byte.credits($$1)  $+ %fs.c2 credits for my fserve.
  ..Add Credits : set %.credits $?="Enter number of credits to add:" | say  $+ %fs.c2 $$1 has been awarded $+ %fs.c1 %.credits  $+ %fs.c2 credits in my fserve. | add $$1 %.credits | say  $+ %fs.c2 $$1 has $+ %fs.c1 $byte.credits($$1)  $+ %fs.c2 credits now.
  ..Remove Credits : set %.credits $?="Enter number of credits to subtract:" | say  $+ %fs.c2 $$1 has lost $+ %fs.c1 %.credits  $+ %fs.c2 credits in my fserve. | add $$1 %.credits | say  $+ %fs.c2 $$1 has $+ %fs.c1 $byte.credits($$1)  $+ %fs.c2 remaining.
  ..Starting Credits : say  $+ %fs.c2 $$1 has been awarded  $+ %fs.c1 %fs.free  $+ %fs.c2 starting credits for my fserve.  Use them wisely and enjoy. | add $$1 %fs.free
  ..Transfer Credits : trans $1 $?="Enter number of credits to transfer:" $?="Enter person to transfer to:"
  -
}
menu nicklist {
  -
  File Server
  .Help : fshelp
  .Fserve Settings : fsconfig
  .Top Downloads : top
  .Info Center : info $1
  .Add to Address List : set %.adress $address($$1,3) | writeini $mircdirdata\address.ini Users %.adress $$1
  .Fserve Credits
  ..In Channel
  ...Status : say  $+ %fs.c2 $$1 has $+ %fs.c1 $byte.credits($$1)  $+ %fs.c2 credits for my fserve.
  ...Add Credits : set %.credits $?="Enter number of credits to add:" | say  $+ %fs.c2 $$1 has been awarded $+ %fs.c1 %.credits  $+ %fs.c2 credits in my fserve. | add $$1 %.credits | say  $+ %fs.c2 $$1 has $+ %fs.c1 $byte.credits($$1)  $+ %fs.c2 credits now.
  ...Remove Credits : set %.credits $?="Enter number of credits to subtract:" | say  $+ %fs.c2 $$1 has lost $+ %fs.c1 %.credits  $+ %fs.c2 credits in my fserve. | add $$1 %.credits | say  $+ %fs.c2 $$1 has $+ %fs.c1 $byte.credits($$1)  $+ %fs.c2 remaining.
  ...Starting Credits : say  $+ %fs.c2 $$1 has been awarded  $+ %fs.c1 %fs.free  $+ %fs.c2 starting credits for my fserve.  Use them wisely and enjoy. | add $$1 %fs.free
  ...Transfer Credits : trans $1 $?="Enter number of credits to transfer:" $?="Enter person to transfer to:"
  ..Over Query
  ...Status : msg $$1  $+ %fs.c2 $$1 has  $+ %fs.c1 $byte.credits($$1)  $+ %fs.c2 credits for my fserve.
  ...Add Credits : set %.credits $?="Enter number of credits to add:" | msg $$1  $+ %fs.c2 $$1 has been awarded $+ %fs.c1 %.credits  $+ %fs.c2 credits in my fserve. | add $$1 %.credits | msg $$1  $+ %fs.c2 $$1 has $+ %fs.c1 $byte.credits($$1)  $+ %fs.c2 credits now.
  ...Remove Credits : set %.credits $?="Enter number of credits to subtract:" | msg $$1  $+ %fs.c2 $$1 has lost $+ %fs.c1 %.credits  $+ %fs.c2 credits in my fserve. | add $$1 %.credits | msg $$1  $+ %fs.c2 $$1 has $+ %fs.c1 $byte.credits($$1)  $+ %fs.c2 remaining.
  ...Starting Credits : msg $$1  $+ %fs.c2 $$1 has been awarded  $+ %fs.c1 %fs.free  $+ %fs.c2 starting credits for my fserve.  Use them wisely and enjoy. | add $$1 %fs.free
  ...Transfer Credits : transq $1 $?="Enter number of credits to transfer:" $?="Enter person to transfer to:"
  -
}
on 1:part:#: {
  if $nick == $me {
    close.timer ad $chan
    if %_offer.chan == $chan { .disable #offer | .timer55 off | unset %_offer.chan }
  }
}
alias trans {
  say  $+ %fs.c2 Transferred $+ %fs.c1 $2  $+ %fs.c2 from $+ %fs.c1 $$1  $+ %fs.c2 to $+ %fs.c1 $3
  del $1 $2 | add $3 $2 
  say  $+ %fs.c1 $1  $+ %fs.c2 has  $+ %fs.c1 $byte.credits($$1)  $+ %fs.c2 credits remaining.
  say  $+ %fs.c1 $3  $+ %fs.c2 has been given $+ %fs.c1 $2  $+ %fs.c2 credits from $+ %fs.c1 $$1  $+ %fs.c2 and now has  $+ %fs.c1 $byte.credits($3)  $+ %fs.c2 .
}
alias transq {
  msg $1 $+ , $+ $3  $+ %fs.c2 Transferred $+ %fs.c1 $2  $+ %fs.c2 from $+ %fs.c1 $$1  $+ %fs.c2 to $+ %fs.c1 $3
  del $1 $2 | add $3 $2 
  msg $1 $+ , $+ $3  $+ %fs.c1 $$1  $+ %fs.c2 has  $+ %fs.c1 $byte.credits($$1)  $+ %fs.c2 credits remaining.
  msg $1 $+ , $+ $3  $+ %fs.c1 $3  $+ %fs.c2 has been given $+ %fs.c1 $2  $+ %fs.c2 credits from $+ %fs.c1 $$1  $+ %fs.c2 and now has  $+ %fs.c1 $byte.credits($3)  $+ %fs.c2 .
}
alias transh del $1 $2 | add $3 $2
alias fsrch {
  if ($1- == *.* || $1- == *.mid || $1- == *.wav || $1- == *.mp3 || $1- == *.zip) { msg = $+ $nick  $+ %fs.c2 I don't think so. | halt }
  msg = $+ $nick  $+ %fs.c2 Searching for  $+ %fs.c1 $1-
  set %.files $findfile(%fs.dir,$1-,0)
  if %.files == 0 || $1- == $null { .msg = $+ $nick  $+ %fs.c2 $+ No file(s) found.  Use form < $+ %fs.c1 $+ srch filename.ext $+ %fs.c2 $+ > or < $+ %fs.c1 $+ srch file*.ex* $+ %fs.c2 $+ > | halt }
  else {
    set %.loop 0
    :fd
    inc %.loop
    set %.file $findfile(%fs.dir,$1-,%.loop) 
    msg = $+ $nick  $+ %fs.c1 %.file
    if (%.loop < %.files) goto fd
    msg = $+ $nick  $+ %fs.c2 To get the file, go to those directories (one directory at a time) to view the description and/or download the file.
  }
  halt
}
#fslch on
on 1:nick:if ($nick == $me) { set %fs.lchcmd ! $+ $newnick $+ * }
on 1:text:%fs.lchcmd:*: {
  if ($byte.credits($nick) == Banned) { _qnotice $nick  $+ %fs.c2 Access denied, you have been banned from my fserve. | halt }
  set %.adress $address($nick,3)
  set %.check $readini $mircdirdata\address.ini Users %.adress
  if (%.check != $convert($nick) && %.check != $null) {
    notice $nick  $+ %fs.c2 $+ File denied, you have an fserve record under $+ %fs.c1 %.check
    .remove $mircdircredits\ $+ $convert($nick) $+ .ini
    halt
  }
  set %.rfile $findfile(%fs.dir,$parm2,1)
  set %.ext $right(%.rfile,3)
  if (%_offer.file == %.rfile) { set %.d 0 }
  elseif (%.rfile == $null) { _qnotice $nick  $+ %fs.c2 $+ I don't have that file.  Please check the spelling. }
  elseif (%.ext isin %fs.lft) {
    if ($byte.credits($nick) == 0 && (%fs.la)) {
      add $nick $calc(%fs.free * %fs.lp)
      writeini $mircdircredits\ $+ $convert($nick) $+ .ini Credits Free Yes
      _qnotice $nick  $+ %fs.c2 An fserve account is required to download this file, so one has been created giving you $+ %fs.c1 $byte.credits($nick)  $+ %fs.c2 of credits.
      _qnotice $nick  $+ %fs.c2 You don't have to go into the fserve at all if you don't want to.  When you run out of credits, you have to upload something to earn more.
    }
    set %.fnp $nopath(%.rfile) | set %.cost $lof(%.rfile)
    if (($byte.credits($nick) == Unlimited || $_not(%fs.la)) && $gets($nick) < %fs.mg) {
      dcc send $nick %.rfile
      _qnotice $nick  $+ %fs.c2 $+ Sending $+ %fs.c1 $nopath(%.rfile)
    }
    elseif $byte.credits($nick) >= %.cost && $gets($nick) < %fs.mg && %.rfile != $null { 
      dcc send $nick %.rfile 
      del $nick %.cost
      writeini $mircdircredits\ $+ $convert($nick) $+ .ini Files %.rfile bought
      _qnotice $nick  $+ %fs.c2 $+ Sending $+ %fs.c1 %.fnp $+  $+ %fs.c2 $+ at a cost of $+ %fs.c1 %.cost  $+ %fs.c2 credits.  Credits remaining: $+ %fs.c1 $byte.credits($nick)
      if (%fs.lcm) { _qnotice $nick  $+ %fs.c2 Warning:  This file will require half as many credits if you went through the fserve.  Use this option at your own risk.  Type $+ %fs.c1 %fs.com  $+ %fs.c2 $+ to get into the fserve. }
    }
    else {
      if $gets($nick) >= %fs.mg _qnotice = $+ $nick  $+ %fs.c2 $+ File transfer limit of $+ %fs.c1 %fs.mg  $+ %fs.c2 $+ files has been reached.
      elseif $byte.credits($nick) <= %.cost _qnotice $nick  $+ %fs.c2 $+ Sorry, credit limit has been reached.  You need  $+ %fs.c1 %.cost  $+ %fs.c2 $+ credit(s) to download.
    }
  }
  else { _qnotice $nick  $+ %fs.c2 Not a leechable file type. }
  if ($_not(%fs.show)) {
    set %.qo $query($nick)
    if (%.qo != $nick) { echo -a 3 $nick requested4 $nopath(%.rfile) 3 $+ . | close -m $nick }
  }
}
#fslch end
on 1:join:#: {
  if ($chan $+ , isin %fs.joinad || %fs.joinad == All) && ($group(#fserve).status == on) && ($nick != $me) {
    if $group(#ratio).status == on _qnotice $nick  $+ %fs.c2 $+ Welcome, you may enter my file server by typing: $+ %fs.c3 %fs.com  $+ %fs.c2 $+ Ratio: $+ %fs.c3 1: $+ %fs.ratio
    else _qnotice $nick  $+ %fs.c2 $+ Welcome, you may enter my file server by typing: $+ %fs.c3 %fs.com
  }
}
; The following two aliases are duplicated because of problems
alias hj return  $+ %fs.c4 Hawkee / Jeremy File Server
alias v return  $+ %fs.c4 $+ v1.5
alias F4 fsconfig
alias fshelp run addons\fserve.txt
alias fsconfig {
  set %.w @Fserve
  if ($window(%.w) == $null) { window -c %.w | window -l %.w $_winpos(10%,10%,20%,20%) %.w %font.basic }
  else { clear %.w }
  titlebar %.w - Fserve Setup
  aline %.w $hj $v
  aline %.w  $+ %fs.c4 $+ Double-click to change settings
  aline %.w  $+ %fs.c2 Active: $+ %fs.c1 $group(#fserve).status
  if (%fs.com != $null) { aline %.w  $+ %fs.c2 Fserve Trigger command: $+ %fs.c1 %fs.com }
  else { aline %.w  $+ %fs.c2 Fserve Trigger command: $+ %fs.c1 None   $+ %fs.c2 }
  if (%fs.dir != $null) { aline %.w  $+ %fs.c2 Serving directory: $+ %fs.c1 %fs.dir }
  else { aline %.w  $+ %fs.c2 Serving directory: $+ %fs.c1 None }
  if (%fs.wel == $null) { aline %.w  $+ %fs.c2 Fserve welcome file: $+ %fs.c1 None }
  else { aline %.w  $+ %fs.c2 Fserve welcome file: $+ %fs.c1 %fs.wel }
  aline %.w  $+ %fs.c2 Ratio: $+ %fs.c1 1: $+ %fs.ratio 
  aline %.w  $+ %fs.c2 Ratio status: $+ %fs.c1 $group(#ratio).status
  if ($_o2tf($group(#custom).status)) { aline %.w  $+ %fs.c2 Fserve Mode: $+ %fs.c1 Custom }
  else { aline %.w  $+ %fs.c2 Fserve Mode: $+ %fs.c1 Normal }
  aline %.w  $+ %fs.c2 Max send transferrs per user: $+ %fs.c1 %fs.ms
  aline %.w  $+ %fs.c2 Max get transferrs to each user: $+ %fs.c1 %fs.mg
  aline %.w  $+ %fs.c2 Free credits for users: $+ %fs.c1 %fs.free
  aline %.w  $+ %fs.c2 Acceptable file types: $+ %fs.c1 %fs.vf
  aline %.w  $+ %fs.c2 Deny files starting with: $+ %fs.c1 %fs.char
  aline %.w  $+ %fs.c2 Record top $+ %fs.c1 %fs.mt  $+ %fs.c2 $+ downloaded file(s) for fserve
  aline %.w  $+ %fs.c2 Join Notice: $+ %fs.c1 %fs.joinad
  aline %.w %=
  aline %.w  $+ %fs.c3 $+ Leeching
  aline %.w  $+ %fs.c2 File Server handles leeching  $+ %fs.c1 $group(#fslch).status
  aline %.w  $+ %fs.c2 Show leeching?  $+ %fs.c1 $_tf2yn(%fs.show)
  aline %.w  $+ %fs.c2 File types to leech:  $+ %fs.c1 %fs.lft
  aline %.w  $+ %fs.c2 Force users to have an account to leech?  $+ %fs.c1 $_tf2yn(%fs.la)
  aline %.w  $+ %fs.c2 If yes to above question, what percentage of free credits given for leeching?  $+ %fs.c1 $calc(%fs.lp * 100) $+ %
  aline %.w  $+ %fs.c2 Leeched files cost more?  $+ %fs.c1 $_tf2yn(%fs.lcm)
  aline %.w %=
  aline %.w  $+ %fs.c3 $+ File Server Colors
  aline %.w  $+ %fs.c2 Highlighter:  $+ %fs.c1 $_col2text(%fs.c1)
  aline %.w  $+ %fs.c2 Main:  $+ %fs.c2 $_col2text(%fs.c2)
  aline %.w  $+ %fs.c2 Touchups:  $+ %fs.c3 $_col2text(%fs.c3)
  aline %.w  $+ %fs.c2 Secondary:  $+ %fs.c4 $_col2text(%fs.c4)
  if ($_o2tf($group(#custom).status)) {
    aline %.w %=
    aline %.w  $+ %fs.c3 $+ Custom Mode
    aline %.w  $+ %fs.c2 Delay Between DIR commands to help prevent lag:   $+ %fs.c1 %fs.cmd
  }
  window -b %.w
}
menu @Fserve {
  dclick: fsopt $1
  Close Setup:window -c @Fserve
}
alias fsopt {
  if ($1 == 3) {
    if ($_o2tf($group(#fserve).status)) { .disable #fserve } | else { .enable #fserve }
  }
  elseif ($1 == 4) { _pentry fscom Enter the command you want to use to trigger the fserve. (It's recommended that the command starts with a !.) }
  elseif ($1 == 5) { 
    %fs.dir = $sdir?="Please enter a new file directory for fserving:"
    if $exists(%fs.dir) == $false { _error Invalid directory }
    if $group(#custom).status == on { window -c @Fserve Setup | activatecustom }
  }
  elseif ($1 == 6) { set %fs.wel $dir="Select a Welcome file" $mircdir }
  elseif ($1 == 7) { _pentry fsratio Enter a number for a ratio. }
  elseif ($1 == 8) {
    if ($_o2tf($group(#ratio).status)) { .disable #ratio } | else { .enable #ratio }
  } 
  elseif ($1 == 9) {
    if ($_o2tf($group(#custom))) { .disable #custom } | else { window -c @Fserve | custom | halt }
  } 
  elseif ($1 == 11) { _pentry fsmg Number of downloads allowed per user at a time.) }
  elseif ($1 == 10) { _pentry fsms Number of uploads allowed per user at a time.) }
  elseif ($1 == 12) { _pentry fsfree Enter the number of credits to give to each user that enters the fserve. }
  elseif ($1 == 13) { _pentry validfiles $+ $_s2p(%fs.vf) Modify the list below and press ENTER when done.  (Put a comma between each extension. *.* for all) }
  elseif ($1 == 14) { _pentry fschar $+ $_s2p(%fs.char) Modify the list below and press ENTER when done.  (No comma or space is necessary between each character.) }
  elseif ($1 == 15) { _pentry fsmt How many top downloads should be recorded? }
  elseif ($1 == 16) { _pentry joinad $+ $_s2p(%fs.joinad) Modify the list below and press ENTER when done.  (Put a comma between each channel name.  Use All for all channels) }
  elseif ($1 == 19) { if ($_o2tf($group(#fslch).status)) { .disable #fslch | unset %fs.lchcmd } | else { .enable #fslch | set %fs.lchcmd ! $+ $me $+ * } }
  elseif ($1 == 20) { set %fs.show $_not(%fs.show) }
  elseif ($1 == 21) { _pentry fslft $+ $_s2p(%fs.lft) Modify the list below and press ENTER.  (Separate each extension with a comma, please.) }
  elseif ($1 == 22) { set %fs.la $_not(%fs.la) }
  elseif ($1 == 23) { _pentry fslp Enter the percentage number and press ENTER. }
  elseif ($1 == 24) { set %fs.lcm $_not(%fs.lcm) }
  elseif ($1 == 27 || $1 == 28 || $1 == 29 || $1 == 30) {
    set %.color $calc($1 - 26)
    _pentry fscolor Enter the corresponding number of a color you want.  (For a list, press CTRL+K for a list and enter the number, but do not keep the color code.)
  }
  elseif ($_o2tf($group(#custom))) {
    if ($1 == 33) { _pentry fscmd Enter the number of seconds to wait between DIR and TOP commands in custom mode to minimize lag. }
  }
  fsconfig
}
alias joinad { set %fs.joinad $1- | if ($right(%fs.joinad,1) != ,) { set %fs.joinad $1- $+ , } | fsconfig }
alias validfiles { set %fs.vf $1- | fsconfig }
alias fschar { set %fs.char $1- | fsconfig }
alias fscom { set %fs.com $1- | fsconfig }
alias fsfree { set %fs.free $1 | fsconfig }
alias fsratio { set %fs.ratio $1 | fsconfig }
alias fsmg { 
  if ($1 > 100) || ($1 < 0) { _error Invalid number.  Try between 1 and 100. }
  set %fs.mg $1 | fsconfig
}
alias fsms { set %fs.ms $1- | fsconfig }
alias fsmt {    
  set %fs.mt $1-
  .remove $mircdirdata\top.ini
  echo %fs.c2 -s Rebuilding top download list
  echo %fs.c2 -s This may take a while
  if $window(@Top Downloads).state == normal window -c @Top Downloads
  redo.toplist | fsconfig
}
alias fslft { set %fs.lft $1- }
alias fslp {
  if ($1 > 100 || $1 < 1) { _error Invalid number.  Please enter a number between 1 and 99. }
  set %fs.lp $calc($1 / 100) | fsconfig
}
alias fscolor { set %fs.c $+ %.color $1 | fsconfig }
alias fscmd { set %fs.cmd $1 | fsconfig }
alias top for 1 %fs.mt top.downloads.echo
alias top.downloads.echo {
  if ($exists($mircdirdata\top.ini)) set %.stat $read -l $+ %.loop $mircdirdata\top.ini
  set %.w @Top Downloads
  if $window(%.w).state == $null {
    window %.w 2 140 240 222 %.w Arial bold 12
    set %.start -1
    :loop
    if %.start > %fs.mt goto next
    aline %.w 0-
    inc %.start
    goto loop
    :next
    inc %.start
    rline %.w %.start  $+ %fs.c3 $+ =========== $+ %fs.c4 End of List $+ %fs.c3 $+ ===========
    rline %.w 1  $+ %fs.c3 $+ ===== $+ %fs.c4 $+ Top %fs.mt downloaded files $+ %fs.c3 $+ ======
  }
  else window %.w $window(%.w).x $window(%.w).y 240 222 %.w Arial bold 12
  set %.position %.loop + 1
  if %.stat ==  $null rline %.w %.position  $+ %fs.c1 %.loop  $+ %fs.c2 None
  else {
    set %.rfilename $gettok(%.stat,1,32)
    set %.downloads $gettok(%.stat,2,32)
    if %.downloads > 1 rline %.w %.position  $+ %fs.c1 %.loop  $+ %fs.c3 $nopath(%.rfilename)  $+ %fs.c2 $+ with $+ %fs.c1 %.downloads  $+ %fs.c2 $+ downloads
    else rline %.w %.position  $+ %fs.c1 %.loop  $+ %fs.c3 $nopath(%.rfilename)  $+ %fs.c2 $+ with $+ %fs.c1 %.downloads  $+ %fs.c2 $+ download
  }
}
alias redo.toplist {
  _progress.1  $+ %fs.c2 $+ Compiling Top Downloads List
  if %fs.mt < $lines($mircdirdata\top.ini) {
    set %.start %fs.mt + 1
    for %.start $lines($mircdirdata\top.ini)  write -dl $+ %.loop $mircdirdata\top.ini
    goto end
  }
  set %.lcv 2
  set %.stop $lines($mircdirdata\download.ini)
  :loop
  if %.lcv > %.stop goto end
  set %.line $read -l $+ %.lcv $mircdirdata\download.ini
  set %.fn $gettok(%.line,1,61)
  set %.fnnp $nopath(%.fn)
  set %.dn $gettok(%.line,2,61)
  set %.ff $findfile(%fs.dir,%.fnnp,1)
  set %.on $readini data\download.ini Files %.ff
  if (%.on == $null) { set %.on 0 }
  if (%.fn != %.ff) { if (%.ff != $null) { set %.dn $calc(%.dn + %.on) | writeini data\download.ini Files %.ff %.dn } | .remini data\download.ini Files %.fn } | else { add.file %.ff %.dn }
  set %.prcnt $int($_p(%.lcv,%.stop)) | _progress.2 %.prcnt  $+ %fs.c2 $+ File number $+ %fs.c1 %.lcv  $+ %fs.c2 $+ of $+ %fs.c1 %.stop | inc %.lcv
  goto loop
  :end
  echo %fs.c2 -s Sorting of top $+ %fs.c1 %fs.mt  $+ %fs.c2 $+ downloaded files is complete | window -c @Progress
}
menu @Top Downloads {
  dclick window -c @Top Downloads
  Set number to record: {
    _pentry fsmt How many top downloads should be recorded?    
    .remove $mircdirdata\top.ini
    echo %fs.c2 -s Rebuilding top download list
    echo %fs.c2 -s This may take a while
    if ($window(@Top Downloads).state == normal) { window -c @Top Downloads }
    redo.toplist | top
  }
  Display top downloads: { top }
  Reset download stats:.remove $mircdirdata\download.ini | .remove $mircdirdata\top.ini | for 1 %fs.mt top.downloads.echo
  -
  Close Window:window -c @Top Downloads
}
alias activate { 
  if %fs.com == $null { set %fs.com $$?="Please enter your trigger command ex:!music" }
  if %fs.dir == $null {
    set %fs.dir $$?="Please enter an fserve directory ex: c:\music" 
    :again
    if $exists(%fs.dir) != $true { set %fs.dir $$?="Invalid fserve directory, please reenter" | goto again }
    else {
      if $group(#custom).status == on {
        window -c @Fserve Setup
        activatecustom
      }
    }
  }
}
alias gets {
  set %.result 0
  set %.loops 1
  :loop
  if %.loops > $send(0) goto end
  if $send(%.loops) == $$1 { inc %.result }
  inc %.loops
  goto loop
  :end
  return %.result
}
alias sends {
  set %.result 0
  set %.loops 1
  :loop
  if %.loops > $get(0) goto end
  if $get(%.loops) == $$1 { inc %.result }
  inc %.loops
  goto loop
  :end
  return %.result
}
ctcp 1:dcc send: {
  if $sends($nick) >= %fs.ms { fsmsg $nick  $+ %fs.c2 $+ Sorry, limit of $+ %fs.c1 %fs.ms  $+ %fs.c2 $+ file transfers per person has been exceeded. | halt }
  elseif $group(#ratio).status == on {
    if $lof($findfile(%fs.dir,$parm3,1)) == $parm6 { fsmsg $nick  $+ %fs.c2 $+ Sorry, the file you have sent already exists on this drive at: $+ %fs.c1 $findfile(%fs.dir,$parm3,1) | halt }
    elseif $lof($findfile($getdir,$parm3,1)) == $parm6 || $lof($findfile($mididir,$parm3,1)) == $parm6 || $lof($findfile($wavedir,$parm3,1)) == $parm6 { fsmsg $nick  $+ %fs.c2 $+ Sorry, file $+ %fs.c1 $parm3  $+ %fs.c2 $+ already exists on this drive. | halt }
    elseif $right($parm3,3) isin %fs.char { fsmsg $nick  $+ %fs.c2  $+ %fs.c1 $+ $parm3  $+ %fs.c2 $+ is an unacceptable file. | fsmsg $nick  $+ %fs.c2 $+ File names may not begin with these characters: $+ %fs.c1 %fs.char | halt } 
    elseif ($right(3,$parm3) isin %fs.vf || %fs.vf == *.*) { set %.nothing done }
    else { fsmsg $nick  $+ %fs.c1 $+ $parm3  $+ %fs.c2 $+ is an unacceptable file type. | fsmsg $nick  $+ %fs.c2 $+ Only these file types will be accepted: $+ %fs.c1 %fs.vf | halt } 
  }
}
ctcp 1:fserve:_qnotice $nick $chr(1) $+ Fserve Access command  $+ %fs.com $+  Ratio is 1: $+ %fs.ratio $h2(%fs.c2) $v(4,%fs.c1)
menu @Info {
  dclick window -c @Info | unset %_fs.info
  New User:info $$?="Display information for what nick?"
  -
  Add Credits:_pentry addcredits Give %_fs.info how many credits?
  Remove Credits: _pentry delcredits Take how many credits from %_fs.info $+ ?
  Clear Credits:delete %_fs.info | add %_fs.info 1
  Transfer Credits : transh %_fs.info $?="Enter number of credits to transfer:" $?="Enter person to transfer to:"
  Unlimited Credits:delete %_fs.info | add %_fs.info Unlimited
  Ban Access:delete %_fs.info | add %_fs.info Banned
  -
  Close:window -c $active | unset %_fs.info
}
alias addcredits { add %_fs.info $1 }
alias delcredits { del %_fs.info $1 }
alias info {
  if ($1 == $null) { _pentry info You didn't enter a nickname to view.  Please enter one and press ENTER. }
  set %.w @Info | set %_fs.info $1
  window -c %.w
  window %.w $_winpos(35%,30%,30%,30%) %.w %basic.font
  aline %.w  $+ %fs.c3 $+ ========== $+ %fs.c4 $+ User info $+  $+ %fs.c3 $+ ==========
  aline %.w  $+ %fs.c2 User info for: $+ %fs.c1 $1
  aline %.w  $+ %fs.c2 Fserve Credits: $+ %fs.c1 $byte.credits($1)
  aline %.w  $+ %fs.c2 Files Uploaded: $+ %fs.c1 $uploads($1)
  aline %.w  $+ %fs.c2 Files Downloaded: $+ %fs.c1 $downloads($1)
  aline %.w  $+ %fs.c2 Date of Last Upload: $+ %fs.c1 $dup($1)
  aline %.w  $+ %fs.c2 Date of Last Download: $+ %fs.c1 $ddown($1)
  aline %.w  $+ %fs.c2 Address of User: $+ %fs.c1 $adrsusr($1)
  aline %.w  $+ %fs.c3 $+ ===== $+ %fs.c4 $+ Right click for options $+ %fs.c3 $+ =====
}
alias infoupdate { if (%_fs.info != $null && %_fs.info == $1) { info %_fs.info } }
alias infocheck { set %.t $window(@Info) | if (%.t == $null) { unset %_fs.info } }
