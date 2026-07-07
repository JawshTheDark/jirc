on 1:load:fserve.init
#Ratio on
#Ratio end
#Custom on
#Custom end
on 1:connect: .disable #offer | .timer 0 5 infocheck
alias fserve.init {
  if (%fs.c1 == $null || %fs.c2 == $null || %fs.c3 == $null || %fs.c4 == $null) { set %fs.c1 4 | set %fs.c2 3 | set %fs.c3 2 | set %fs.c4 14 }
  if ($exists($mircdirdata) == $false) { run command.com /c md $mircdirdata }
  if ($exists($mircdircredits) == $false) { run command.com /c md $mircdircredits }
  if (%fs.ratio == $null) { set %fs.ratio 2 }
  if (%fs.mg == $null) { set %fs.mg 5 }
  if (%fs.ms == $null) { set %fs.ms 5 }
  if (%fs.free == $null) { set %fs.free 1048576 }
  if (%fs.vf == $null) { set %fs.vf wav,mid,zip,jpg,txt,exe,gif,mp3 }
  if (%fs.char == $null) { set %fs.char !@ }
  if (%fs.mt == $null) { set %fs.mt 10 }
  if (%fs.adtime == $null) { set %fs.adtime 900 }  
  if (%fs.show == $null) { set %fs.show $false }
  if (%fs.joinad == $null) { set %fs.joinad None }
  if (%fs.lft == $null) { set %fs.lft wav,mid,mp3 }
  if (%fs.la == $null) { set %fs.la $false }
  if (%fs.lp == $null) { set %fs.lp .5 }
  if (%fs.lcm == $null) { set %fs.lcm $true }
  if (%fs.cmd == $null) { set %fs.cmd 5 }
  .disable #fserve | .disable #custom | .disable #fslch | .disable #ratio
}
on 1:text:%fs.com:*:{
  if %fs.com == ! $+ $me && $2 != $null {
    if $2 == $nopath(%_offer.file) && $remove($1,!) == $me { 
      dcc send $nick %_offer.file 
      _qnotice $nick  $+ %fs.c2 $+ Sending: $+ %fs.c1 $nopath(%_offer.file)  $+ %fs.c2 $+ Size: $+ %fs.c3 $lof(%_offer.file)  $+ %fs.c2 $+ bytes
    } 
    else _qnotice $nick 4Error: $+ %fs.c2 Invalid filename, current file being offered: $+ %fs.c3 $nopath(%_offer.file)
  }
  elseif $group(#fserve).status == on && $fserv($nick) == $null {
    set %.host $readini $mircdircredits\ $+ $convert($nick) $+ .ini Host Address
    if %.host == $null { writeini $mircdircredits\ $+ $convert($nick) $+ .ini Host Address $mask($fulladdress,4) | set %.host $mask($fulladdress,4) }
    if %.host != $mask($fulladdress,4) {
      notice $nick  $+ %fs.c2 Sorry,  $+ %fs.c1 %.host  $+ %fs.c2 has already taken that nickname
      notice $nick  $+ %fs.c2 Please choose a new nickname for access.
      halt
    }
    else {
      if $exists(%fs.wel) == $true fserve $nick 100 %fs.dir %fs.wel
      else fserve $nick 100 %fs.dir
    }
  }
}
on 1:text:!list:#:_qnotice $nick You may enter my file server by typing: $+ %fs.c3 %fs.com  $+ %fs.c2 $+ Ratio: $+ %fs.c3 1: $+ %fs.ratio
#fserve on
#fserve end
#offer off
on 1:text:!*:*:{
  if $2 == $nopath(%_offer.file) && $remove($1,!) == $me { 
    dcc send $nick %_offer.file 
    _qnotice $nick  $+ %fs.c2 $+ Sending: $+ %fs.c1 $nopath(%_offer.file)  $+ %fs.c2 $+ Size: $+ %fs.c3 $lof(%_offer.file)  $+ %fs.c2 $+ bytes
  } 
  elseif $remove($1,!) == $me _qnotice $nick 4Error: $+ %fs.c2 Invalid filename, current file being offered: $+ %fs.c3 $nopath(%_offer.file)
  halt
}
alias free {
  set %.tfiles $findfile(%_offer.directory,*.*,0)
  if (%.tfiles != $null) {
    set %_offer.file $findfile(%_offer.directory,*.*,$r(1,%.tfiles))
    msg %_offer.chan  $+ %fs.c2 $+ To get a free random file, you may type $+ %fs.c3 ! $+ $me $nopath(%_offer.file)  $+ %fs.c2 $+ to receive a copy.  File size $+ %fs.c1 $lof(%_offer.file)  $+ %fs.c2 $+ bytes 
  }
  else { 
    echo 4 -a Error $+ %fs.c2 No files found in directory
    .disable #offer
  }
}
#offer end
on 1:text:%fs.com:?:_qnotice $nick Sorry %fs.com is shut down at the moment.
alias fsmsg if ($fserv($1).status == active) { msg = $+ $1 $2- } | else { notice $1 $2- }
on 1:sendfail:*.*: {
  set %.credits $lof($filename)
  if $group(#ratio).status == on {
    set %.s $readini $mircdircredits\ $+ $nick $+ .ini Files $filename
    if (%.s == bought) {
      remini $mircdircredits\ $+ $nick $+ .ini Files $filename
      fsmsg $nick  $+ %fs.c2 $+ File: $+ %fs.c1 $nopath($filename)  $+ %fs.c2 $+ did not complete. 
      fsmsg $nick  $+ %fs.c1 %.credits  $+ %fs.c2 credits have been reimbursed to your account. 
      add $nick %.credits
    }
    elseif (%.s == half) {
      set %.credits $calc(%.credits / 2)
      remini $mircdircredits\ $+ $nick $+ .ini Files $filename
      fsmsg $nick  $+ %fs.c2 $+ File: $+ %fs.c1 $nopath($filename)  $+ %fs.c2 $+ did not complete. 
      fsmsg $nick  $+ %fs.c1 %.credits  $+ %fs.c2 credits have been reimbursed to your account. 
      add $nick %.credits
    }
    infoupdate $nick
  }
}
alias fslfcm { if (%.ext isin %fs.lft && $_o2tf($group(#fslch)) && (%fs.lcm)) { return $true } | else { return $false } }
alias mget {
  set %.tfile $findfile($2,$3-,%.loop)
  set %.ext $right(%.tfile,3)
  set %.cost $lof(%.tfile)
  if ($fslfcm) { set %.cost $calc(%.cost / 2) }
  if $2 $+ \ $+ $nopath(%.tfile) == %.tfile || $2 $+ $nopath(%.tfile) == %.tfile {
    if ($group(#ratio).status == off || $byte.credits($1) == Unlimited && $gets($1) < %fs.mg) {
      dcc send $1 %.tfile
      msg = $+ $1  $+ %fs.c2 $+ Sending $+ %fs.c1 $nopath(%.tfile)
    }
    elseif ($byte.credits($1) >= %.cost && $gets($1) < %fs.mg && %.tfile != $null) { 
      dcc send $1 %.tfile 
      del $1 %.cost
      if ($fslfcm) { set %.t Half }
      else { set %.t Bought }
      writeini $mircdircredits\ $+ $convert($1) $+ .ini Files %.tfile %.t
      msg = $+ $1  $+ %fs.c2 $+ Sending $+ %fs.c1 $nopath(%.tfile)  $+ %fs.c2 $+ at a cost of $+ %fs.c1 %.cost  $+ %fs.c2 credits.  Credits remaining: $+ %fs.c1 $byte.credits($1)
      if ($fslfcm) { msg = $+ $1  $+ %fs.c2 $+ You have just saved $+ %fs.c1 %.cost  $+ %fs.c2 credits by getting this type of file through the fserve.  Good job! }
    }
    else {
      if ($gets($1) >= %fs.mg) { msg = $+ $1  $+ %fs.c2 $+ File transfer limit of $+ %fs.c1 %fs.mg  $+ %fs.c2 $+ files has been reached. }
      elseif ($byte.credits($1) <= %.cost) { msg = $+ $1  $+ %fs.c2 $+ Sorry, credit limit has been reached.  You need  $+ %fs.c1 %.cost  $+ %fs.c2 $+ credit(s) to download. }
      halt
    }
  }
  if ( %.loop == %.tfiles && %.tfiles >= 2 ) || ( $2 $+ \ $+ $nopath(%.tfile) != %.tfile && $2 $+ $nopath(%.tfile) != %.tfile ) || %.tfile == $null { msg = $+ $1  $+ %fs.c2 $+ End of listing for $+ %fs.c1 $+ $3- | halt } 
  infoupdate $1
}
alias cmdd {
  unset %_fs.d $+ $1
  if (%fs.cmd != 0) { msg = $+ $1  $+ %fs.c2 Lag prevention delay time up. }
}
on 1:serv:*: {
  if $byte.credits($nick) == banned {
    msg = $+ $nick  $+ %fs.c2 $+ Sorry, you have been banned from this fserve
    close -f $nick
    halt
  }
  if $1 == get {
    set %.tfiles $findfile($fserv($nick).cd,$2-,0)
    if %.tfiles == 0 || $2- == $null { .msg = $+ $nick  $+ %fs.c2 $+ No file(s) found.  Use form < $+ %fs.c1 $+ get filename.ext $+ %fs.c2 $+ > or < $+ %fs.c1 $+ get file*.ex* $+ %fs.c2 $+ > | halt }
    else for 1 %.tfiles mget $nick $cd $2-
    halt
  }
  elseif ($1 == dir || $1 == ls) {
    if ($group(#ratio).status == on) { msg = $+ $nick  $+ %fs.c2 $+ Credit status: $+ %fs.c3 $byte.credits($nick) }
    msg = $+ $nick  $+ %fs.c2 $+ Type $+ %fs.c1 Help $+ %fs.c2 for Commands
    if ($group(#custom).status == on) {
      if (%_fs.d [ $+ [ $nick ] ]) { msg = $+ $nick  $+ %fs.c3 Lag prevention $+ %fs.c2 $+ :  Please wait $+ %fs.c1 %fs.cmd  $+ %fs.c2 seconds before typing the command again. | halt }
      msg = $+ $nick  $+ %fs.c2 $+ Directory listing for: $+ %fs.c1 $remove($cd,$left(%fs.dir,3))
      set %.loop 1
      :loop
      if (%.loop > $readini $mircdirdata\cat.ini directories total) { goto done }
      set %fs.dir.check $readini $mircdirdata\cat.ini directories %.loop
      if (%fs.dir.check == $remove($cd,$left(%fs.dir,3))) { directory $nick }
      elseif ($remove($cd,$left(%fs.dir,3)) isin %fs.dir.check) {
        set %fs.dir.check %fs.dir.check $+ \
        set %.slashes $count(%fs.dir.check,$chr(92))
        set %fs.dir.check $gettok(%fs.dir.check,%.slashes,92)
        set %.length $len(%fs.dir.check)
        set %.distance 20 - %.length
        set %.check $cd $+ \ $+ %fs.dir.check
        if ($exists(%.check)) { msg = $+ $nick  $+ %fs.c2 %fs.dir.check $str(%.distance,$chr(160))  $+ %fs.c1 <DIR> }
      }
      inc %.loop
      goto loop
      :done
      set %.total $readini $mircdirdata\cat.ini $remove($cd,$left(%fs.dir,3)) files
      if (%.total == $null) { set %.total 0 }
      msg = $+ $nick  $+ %fs.c2 $+ End of list for: $+ %fs.c1 $remove($cd,$left(%fs.dir,3))  $+ %fs.c2 $+ with $+ %fs.c1 %.total  $+ %fs.c2 $+ file(s)
      set %_fs.d $+ $nick $true
      .timer= $+ $nick 1 %fs.cmd cmdd $nick
      halt
    }
  }
  elseif $1 == help {
    msg = $+ $nick  $+ %fs.c2 $+ File serving commands:
    msg = $+ $nick  $+ %fs.c1 $+ Dir, ls: $+ %fs.c2 Displays the directory listing
    msg = $+ $nick  $+ %fs.c1 $+ Get: $+ %fs.c2 Gets a file or mutiple files
    msg = $+ $nick  $+ %fs.c2 $+ Syntax: < $+ %fs.c1 $+ get *.mid $+ %fs.c2 $+ > < $+ %fs.c1 $+ get song.mid $+ %fs.c2 $+ > < $+ %fs.c1 $+ get s*.* $+ %fs.c2 $+ > etc.
    msg = $+ $nick  $+ %fs.c1 $+ Read: $+ %fs.c2 Reads the contents of a file
    msg = $+ $nick  $+ %fs.c1 $+ Cd: $+ %fs.c2 Change directory, similar syntax to Dos
    msg = $+ $nick  $+ %fs.c1 $+ Stats: $+ %fs.c2 Use Stats < $+ %fs.c1 $+ Filename.ext $+  $+ %fs.c2 $+ > for number of downloads
    msg = $+ $nick  $+ %fs.c1 $+ Stats: $+ %fs.c2 Displays your credit and ratio status
    msg = $+ $nick  $+ %fs.c1 $+ Top: $+ %fs.c2 Top %fs.mt downloaded files
    msg = $+ $nick  $+ %fs.c1 $+ Srch: $+ %fs.c2 Find the directory of a file (some wildcards accepted).
    halt
  }
  elseif $1 == top { 
    if $2 == $0 {
      msg = $+ $nick  $+ %fs.c2 $+ Top $+ %fs.c1 %fs.mt  $+ %fs.c2 $+ downloaded files
      for 1 %fs.mt top.downloads $nick
      msg = $+ $nick  $+ %fs.c2 $+ Type $+ %fs.c1 Top $+ %fs.c2 < $+ %fs.c1 $+ Number $+ %fs.c2 $+ > to download file
      halt
    }
    set %.stat $read -l $+ $2 $mircdirdata\top.ini
    set %.tfile $gettok(%.stat,1,32)
    if $2 !isnum || $2 > %fs.mt || $2 < 1 {
      msg = $+ $nick 4Error: $+ %fs.c2 Invalid input, please select a number $+ %fs.c1 1- $+ %fs.mt
      halt
    }
    if $exists(%.tfile) {
      set %.dir $nofile(%.tfile)
      set %.tfile $nopath(%.tfile)
      set %.tfiles 1 | set %.loop 1
      mget $nick %.dir %.tfile  
    }
    else { 
      msg = $+ $nick  $+ %fs.c1 %.tfile  $+ %fs.c2 $+ could not be found in that location
    }
    halt
  }
  elseif $1 == stats {
    if $2 == $0 { 
      msg = $+ $nick  $+ %fs.c2 $+ Current ratio: $+ %fs.c1 1: $+ %fs.ratio
      msg = $+ $nick  $+ %fs.c2 $+ You have $+ %fs.c1 $byte.credits($nick)  $+ %fs.c2 $+ credit(s).
      msg = $+ $nick  $+ %fs.c2 $+ Files sent to you: $+ %fs.c1 $downloads($nick)
      msg = $+ $nick  $+ %fs.c2 $+ Files received from you: $+ %fs.c1 $uploads($nick)  
      set %.nick $readini $mircdirdata\address.ini Users $address($nick,3)
      if (%.nick != $nick && $byte.credits($nick) == 0) { msg = $+ $nick  $+ %fs.c2 $+ You have $+ %fs.c1 $byte.credits(%.nick)  $+ %fs.c2 $+ credits under this nick: $+ %fs.c1 %.nick }
      halt
    }
    set %.tfile $cd $+ \ $+ $2  
    set %.downloads $readini $mircdirdata\download.ini Files %.tfile
    if (%.downloads == $0) { msg = $+ $nick  $+ %fs.c2 $+ No record found for: $+ %fs.c1 $2 }
    else { msg = $+ $nick  $+ %fs.c1 $2  $+ %fs.c2 $+ has been downloaded $+ %fs.c1 %.downloads  $+ %fs.c2 $+ Time(s). }
    halt
  }
  elseif ($1 == srch) { fsrch $2 $3 $4 $5 $6 $7 $8 $9 $10 }
  elseif ($1 == cd) { if ($2 == $null) { msg = $+ $nick  $+ %fs.c2 $+ Current Directory $+ %fs.c1 $cd } | if $_o2tf($group(#custom)) { unset %_fs.d $+ $nick } }
  elseif ($1 != cd.. && $1 != exit && $1 != bye && $1 != quit && $1 != read && $1 != s && $1 != c) { halt }
}
on 1:filesent:*.*: {
  newfile $nick download
  if $readini $mircdircredits\ $+ $convert($nick) $+ .ini Files $filename == bought remini $mircdircredits\ $+ $convert($nick) $+ .ini Files $filename
  flushini $mircdircredits\ $+ $convert($nick) $+ .ini
  increment $filename
  writeini $mircdircredits\ $+ $convert($nick) $+ .ini Transfer $filename download
  writeini $mircdircredits\ $+ $convert($nick) $+ .ini Date download $adate
}
on 1:filercvd:*.*: {
  if $group(#ratio).status == on {
    set %.temp %fs.ratio * $lof($filename) 
    add $nick %.temp
    fsmsg $nick  $+ %fs.c2 $+ Upload of $+ %fs.c1 $nopath($filename)  $+ %fs.c2 $+ complete: Credit(s) earned: $+ %fs.c1 %.temp  $+ %fs.c2 $+ Total Credits: $+ %fs.c1 $byte.credits($nick)  $+ %fs.c2 $+ credit(s)
  }
  newfile $convert($nick) uploads
  writeini $mircdircredits\ $+ $convert($nick) $+ .ini Transfer $nopath($filename) upload
  writeini $mircdircredits\ $+ $convert($nick) $+ .ini Date upload $adate
}
on 1:close:!:.timer= $+ $nick off
alias hj return  $+ %fs.c4 Hawkee / Jeremy File Server
alias v return  $+ %fs.c4 $+ v1.5
alias check.custom {
  if $group(#custom) == on {
    set %fs.check %fs.numfiles + 1
    if $findfile(%fs.dir,*.*,%fs.check) != $null || $findfile(%fs.dir,*.*,%fs.numfiles) == $null {
      dispa Directory structure of $+ %fs.c1 Custom Fserve has changed. Please type $+ %fs.c1 /compile $+ %fs.c2 to re-compile
      dispa Press $+ %fs.c1 F4 and switch to $+ %fs.c1 Normal mode to avoid this message.
    }
  }
}
on 1:open:!: {
  check.custom
  if $group(#custom).status != on  msg = $+ $nick $hj $v
  else msg = $+ $nick $hj $v Custom File-Serve Mode
  msg = $+ $nick  $+ %fs.c2 $+ Available at: $+ %fs.c1 http://www.pairc.com/pnp
  msg = $+ $nick  $+ %fs.c2 $+ Type $+ %fs.c1 Help $+ %fs.c2 for Commands
  if $group(#custom).status == on {
    set %.dir.letters $len(%fs.dir)
    dec %.dir.letters 3
    set %fs.curdir $right(%fs.dir,%.dir.letters)
    dec %.dir.letters
    set %fs.curdir $left(%fs.curdir,%.dir.letters)
    set %. $+ $nick $+ cd %fs.curdir 
  }
  if $group(#ratio).status == on {
    set %.adress $address($nick,3)
    set %.check $readini $mircdirdata\address.ini Users %.adress
    if (%.check == $null) { writeini $mircdirdata\address.ini Users %.adress $convert($nick) }
    elseif (%.check != $convert($nick) && %.check != $null) {
      msg = $+ $nick  $+ %fs.c2 $+ Free credits denied, your record lies under this nick: $+ %fs.c1 %.check
      .remove $mircdircredits\ $+ $convert($nick) $+ .ini
      halt
    }
    if ($readini $mircdircredits\ $+ $convert($nick) $+ .ini Credits Free != Yes) { add $nick %fs.free | writeini $mircdircredits\ $+ $convert($nick) $+ .ini Credits Free Yes }
    infoupdate $nick
  }
}
alias newfile incini credits $1 Transfer $2 1
alias uploads return $check($1,Transfer,uploads)
alias downloads return $check($1,Transfer,download)
alias dup set %.c $check($1,Date,upload) | if (%.c == 0) { return None } | else { return %.c }
alias ddown set %.c $check($1,Date,download) | if (%.c == 0) { return None } | else { return %.c }
alias adrsusr set %.c $check($1,Host,Address) | if (%.c == 0) { return None } | else { return %.c }
alias check {
  set %.number $readini $mircdircredits\ $+ $convert($1) $+ .ini $2 $3
  if (%.number == $null) { return 0 | goto end }
  return %.number
  :end
}
alias incini {
  set %.credits $readini $mircdir $+ $1 $+ \ $+ $convert($2) $+ .ini $3 $4
  if %.credits == $null || $5 == Unlimited || $5 == Banned {
    writeini $mircdir $+ $1 $+ \ $+ $convert($2) $+ .ini $3 $4 $5
    goto end
  }
  inc %.credits $5
  writeini $mircdir $+ $1 $+ \ $+ $convert($2) $+ .ini $3 $4 %.credits
  :end
}
alias add incini Credits $1 Credits Credits $2 | infoupdate $1
alias byte.credits return $check($1,Credits,Credits)
alias del {
  set %.credits $readini $mircdircredits\ $+ $convert($1) $+ .ini Credits Credits
  if %.credits == $null {
    writeini $mircdircredits\ $+ $convert($1) $+ .ini Credits Credits 0
    goto end
  }
  dec %.credits $2
  if (%.credits < 1) { set %.credits 1 }
  writeini $mircdircredits\ $+ $convert($1) $+ .ini Credits Credits %.credits
  :end
  infoupdate $1
}
alias delete {
  remini $mircdircredits\ $+ $convert($1) $+ .ini Credits
}
alias convert {
  set %.nickname $left($1,8)
  set %.nickname $replace(%.nickname,[,_)
  set %.nickname $replace(%.nickname,],_)
  set %.nickname $replace(%.nickname,|,_)
  set %.nickname $replace(%.nickname,^,_)
  set %.nickname $replace(%.nickname,\,_)
  set %.nickname $replace(%.nickname,-,_)
  return %.nickname
}
alias increment {
  if (%fs.dir isin $1) {
    incini data download Files $1 1
    set %.downloads $readini $mircdirdata\download.ini Files $1
    add.file $1 %.downloads
  }
}
alias add.file for 1 %fs.mt insert $1 $2
alias insert {
  if ($exists($mircdirdata\top.ini)) set %.tfile.check $read -l $+ %.loop $mircdirdata\top.ini
  if %.tfile.check == $null { set %.tfile.check None 0 }
  if $gettok(%.tfile.check,1,32) == $1 { write -l $+ %.loop $mircdirdata\top.ini $1 $2 | set %.loop %fs.mt | if $window(@Top Downloads).state == normal top | goto done }
  elseif $gettok(%.tfile.check,2,32) < $2 {
    write -ds $+ $1 $mircdirdata\top.ini
    write -il $+ %.loop $mircdirdata\top.ini $1 $2
    set %.limit %fs.mt + 1
    write -dl $+ %.limit $mircdirdata\top.ini
    set %.loop %fs.mt
    if $window(@Top Downloads).state == normal top
    goto done
  }
  :done
}
alias top.downloads {
  if ($exists($mircdirdata\top.ini)) set %.stat $read -l $+ %.loop $mircdirdata\top.ini
  if %.stat ==  $null msg = $+ $1  $+ %fs.c1 %.loop  $+ %fs.c2 None
  else {
    set %.tfilename $gettok(%.stat,1,32)
    set %.downloads $gettok(%.stat,2,32)
    set %.describe $readini $mircdirdata\describe.ini Files $nopath(%.tfilename)
    if (%.describe == $null) { set %.describe No description written or one isn't necessary }
    if %.downloads > 1 msg = $+ $1  $+ %fs.c1 %.loop  $+ %fs.c3 $nopath(%.tfilename)  $+ %fs.c2 $+ with $+ %fs.c1 %.downloads  $+ %fs.c2 $+ downloads --  $+ %fs.c4 $+ %.describe
    else msg = $+ $1  $+ %fs.c1 %.loop  $+ %fs.c3 $nopath(%.tfilename)  $+ %fs.c2 $+ with $+ %fs.c1 %.downloads  $+ %fs.c2 $+ download --  $+ %fs.c4 $+ %.describe
  }
}
alias des {
  if ($1 == $null) { set %descfile $nopath($dir="Please Select a file for new description") %fs.dir | set %des $?="Enter description for selected file" }
  else { set %descfile $findfile(%fs.dir,$1,1) | set %descfile $nopath(%descfile) | if (%descfile == $null) { dispa File not found.  Make sure it is correct and try again. | return } }
  if ($2 != $null) { set %des $2- }
  writeini $mircdirdata\describe.ini Files %descfile %des
  dispa Added  $+ %fs.c1 %des as description for $+ %fs.c1 %descfile
  unset %des | unset %descfile
}
alias directory {
  set %fs.dir.loop 1
  :start
  if (%fs.dir.loop > $readini $mircdirdata\cat.ini $remove($fserv($1).cd,$left(%fs.dir,3)) files) { goto end }
  set %.tfile $readini $mircdirdata\cat.ini $remove($fserv($1).cd,$left(%fs.dir,3)) %fs.dir.loop 
  set %.length $gettok(%.tfile,2,32)
  set %.tfile $gettok(%.tfile,1,32)
  set %.size $len(%.tfile)
  set %.distance 15 - %.size
  set %.path $fserv($1).cd $+ $chr(92) $+ %.tfile
  set %.description $readini $mircdirdata\describe.ini Files %.tfile
  if ($exists(%.path)) {
    if (%.description != $null) { .msg = $+ $1  $+ %fs.c2 %.tfile $str(%.distance,$chr(160))  $+ %fs.c3 %.length bytes  $+ %fs.c4 %.description }
    else { .msg = $+ $1  $+ %fs.c2 %.tfile $str(%.distance,$chr(160))  $+ %fs.c3 %.length bytes }
  }
  inc %fs.dir.loop
  goto start
  :end
}
;################## Required for the Compilation of the File Serving Directory Structure ##################
alias compile {
  if (%fs.dir == $null) { %fs.dir = $sdir?="Please enter a file directory for fserving:" }
  if ($exists($mircdirdata\describe.ini)) { remove $mircdirdata\descbak.ini | rename $mircdirdata\describe.ini $mircdirdata\descbak.ini }
  echo %fs.c2 -a Compiling directory structure of: $+ %fs.c1 %fs.dir
  _progress.1  $+ %fs.c2 $+ Compiling Fserve List | set %.loop 1
  flushini $mircdirdata\cat.ini
  .remove $mircdirdata\cat.ini
  unset %fs.curdir
  set %fs.numfiles $findfile(%fs.dir,*.*,0)
  for 1 %fs.numfiles writefile
  window -c @Progress
  echo -a  $+ %fs.c1 %fs.dir  $+ %fs.c2 has been successfully compiled 
}
alias progress  set %.prcnt $int($_p(%.loop,%fs.numfiles)) | _progress.2 %.prcnt  $+ %fs.c2 $+ File number $+ %fs.c1 %.loop  $+ %fs.c2 $+ of $+ %fs.c1 %fs.numfiles
alias writefile {
  set %.current.file $findfile(%fs.dir,*.*,%.loop)
  set %.desc $readini $mircdirdata\descbak.ini Files %.current.file
  if (%.desc != $null) { writeini $mircdirdata\describe.ini Files $nopath(%.current.file) %.desc }
  set %.tcf $nopath(%.current.file) | set %.desc $readini $mircdirdata\descbak.ini Files %.tcf
  if (%.desc != $null) { writeini $mircdirdata\describe.ini Files %.tcf %.desc }
  set %.slash.count $count(%.current.file,$chr(92))
  if (%.slash.count > 2) { set %.slash.count 2- [ $+ [ %.slash.count ] ] }
  if (%fs.curdir != $gettok(%.current.file,%.slash.count,92)) { newdirectory $gettok(%.current.file,%.slash.count,92) }
  set %fs.curdir $gettok(%.current.file,%.slash.count,92)
  addfile $gettok(%.current.file,%.slash.count,92)
  set %.tfile.number $readini $mircdirdata\cat.ini %fs.curdir files
  writeini $mircdirdata\cat.ini %fs.curdir %.tfile.number $nopath(%.current.file) $lof(%.current.file)
  progress
}
alias addfile incini data cat $1 files 1
alias newdirectory {
  set %.directories $readini $mircdirdata\cat.ini directories total
  if (%.directories == $null) {
    writeini $mircdirdata\cat.ini directories total 1
    writeini $mircdirdata\cat.ini directories 1 $1
    goto end
  }
  inc %.directories
  writeini $mircdirdata\cat.ini directories total %.directories
  writeini $mircdirdata\cat.ini directories %.directories $1
  :end
}
;############################## Initialize Custom F-Serve Mode ##############################
alias custom {
  set %.w @Important
  window -c %.w
  window %.w 120 30 400 272 %.w %font.basic
  if $line(%.w,0) == 0  for 1 7 aline -c0 %.w -
  echo %.w  $+ %fs.c2 $+ The Custom Fserve will allow you to utilize a more professional looking Fserve while at the same time giving descriptions to any of the files within your Fserve.  This is not recommended for newer users who may not know how an Fserve works.  This will first need to compile the directory structure of your Fserve directory to text so that it can be displayed to users.  This process could take several minutes on slower computers.  If you tend to change around the files within your fserve, this may not be a good idea to use, for it will require you to re-compile the directory structure every time you add or delete fi
  rline %.w 6  $+ %fs.c2 $+ Custom File Server 4(Please Read)
  rline %.w 7  $+ %fs.c3 $+ ===========================================================
  aline %.w  $+ %fs.c3 $+ ================== $+ %fs.c4 $+ Double click to Proceed  $+ %fs.c3 $+ ===================
}
alias activatecustom {
  window -c @Important
  if $right(%fs.dir,1) != $chr(92) { set %fs.dir %fs.dir $+ $chr(92) }
  .disable #custom
  compile
  .enable #custom
}
menu @Important {
  dclick activatecustom
  Activate:activatecustom
  Cancel:window -c @Important
}
alias for {
  set %.loop $1
  :loop
  if %.loop > $2 goto end
  $3-
  inc %.loop
  goto loop
  :end
}
alias ad msg #  $+ %fs.c2 $+ To get into my file server, you may type: $+ %fs.c1 %fs.com  $+ %fs.c2 $+ Ratio: $+ %fs.c3 1: $+ %fs.ratio
