/* old Windows (7) has no colour emoji: drop emoji characters there, keep the text */
(function(){
  try{
    var c=document.createElement("canvas");c.width=c.height=40;var x=c.getContext("2d");
    x.textBaseline="top";x.font="28px sans-serif";x.fillText("\uD83C\uDFE0",2,2);
    var d=x.getImageData(0,0,40,40).data,color=false;
    for(var i=0;i<d.length;i+=4){if(d[i+3]>40&&(Math.abs(d[i]-d[i+1])>25||Math.abs(d[i+1]-d[i+2])>25)){color=true;break;}}
    if(color)return;
  }catch(e){return;}
  var RE=/[\uD83C-\uD83E][\uDC00-\uDFFF]\uFE0F?\s?|[\u2B50\u26A0\u2753\u270F\u2705\uFE0F]\s?/g;
  function clean(root){
    var w=document.createTreeWalker(root,NodeFilter.SHOW_TEXT,null,false),n,list=[];
    while((n=w.nextNode())){var pn=n.parentNode&&n.parentNode.nodeName;if(pn==="SCRIPT"||pn==="STYLE")continue;if(RE.test(n.nodeValue))list.push(n);RE.lastIndex=0;}
    list.forEach(function(t){t.nodeValue=t.nodeValue.replace(RE,"");});
  }
  function run(){clean(document.body);}
  if(window.MutationObserver){
    var busy=false;
    new MutationObserver(function(){if(busy)return;busy=true;setTimeout(function(){busy=false;run();},30);}).observe(document.body,{childList:true,subtree:true,characterData:true});
  }
  run();
})();
