class Base {
  #n = new Map([["k", "base"]]);
  baseRead() { return this.#n.get("k"); }
  static hasBase(o) { return #n in o; }
}
class Sub extends Base {
  #n = "sub";
  subRead() { return this.#n; }
  static hasSub(o) { return #n in o; }
}
const s = new Sub();
console.log(s.baseRead(), s.subRead());
console.log(Base.hasBase(new Base()), Sub.hasSub(new Base()), Sub.hasSub(s));
class Outer {
  #a = "outer a";
  #b = "outer b";
  inner() {
    const self = this;
    class Inner {
      #a = "inner a";
      read() { return [this.#a, #a in self, self.#b]; }
    }
    return new Inner().read().join(", ");
  }
}
console.log(new Outer().inner());
class Early {
  read() { return this.#late; }
  #late = "declared after use";
}
console.log(new Early().read());
class G {
  get #v() { return "getter"; }
  m() { return this.#v; }
}
class H extends G {
  #v = "field";
  both() { return [this.m(), this.#v]; }
}
console.log(new H().both().join(" / "));
